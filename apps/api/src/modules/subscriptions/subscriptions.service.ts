import { deleteLockedOutboxRows, type LockedOutboxRow } from '../mail/local-outbox-deletion';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { addCalendarMonths } from '@cp/shared';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { pageMetadata } from '../../common/page-query.dto';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';
import { SubscriptionCodeService } from './subscription-code.service';
import type {
  CreateSubscriptionDto,
  SubscriptionListQueryDto,
  UpdateSubscriptionDto,
} from './subscriptions.dto';

const subscriptionInclude = {
  customer: {
    select: { id: true, customerCode: true, nameEn: true, nameAr: true, status: true },
  },
  currencyDefinition: true,
  serviceType: { select: { id: true, code: true, name: true, active: true } },
  servicePackage: { include: { terms: { orderBy: { termMonths: 'asc' as const } } } },
  identifiers: { orderBy: { createdAt: 'asc' as const } },
  connections: {
    include: {
      technicalConnection: {
        select: { id: true, code: true, name: true, type: true, enabled: true },
      },
    },
    orderBy: { createdAt: 'asc' as const },
  },
} as const;

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly subscriptionCode: SubscriptionCodeService,
  ) {}

  async list(query: SubscriptionListQueryDto) {
    const search = query.search?.trim();
    const where = {
      customerId: query.customerId,
      serviceTypeId: query.serviceTypeId,
      servicePackageId: query.servicePackageId,
      currency: query.currency,
      status: query.status,
      renewalDate:
        query.renewalFrom || query.renewalTo
          ? {
              gte: query.renewalFrom ? new Date(query.renewalFrom) : undefined,
              lte: query.renewalTo ? new Date(query.renewalTo) : undefined,
            }
          : undefined,
      ...(query.billingEntityId ? { customer: { billingEntityId: query.billingEntityId } } : {}),
      // No `mode: 'insensitive'` here: that filter is Postgres/MongoDB-only and Prisma throws a
      // validation error for it against a mysql datasource. MariaDB's utf8mb4_unicode_ci columns
      // are already case-insensitive by collation, so a plain `contains` is sufficient.
      ...(search
        ? {
            OR: [
              { subscriptionCode: { contains: search } },
              { name: { contains: search } },
              { customer: { nameEn: { contains: search } } },
              { customer: { nameAr: { contains: search } } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.subscription.findMany({
        where,
        include: subscriptionInclude,
        orderBy: [{ renewalDate: 'asc' }, { subscriptionCode: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.subscription.count({ where }),
    ]);
    return {
      data: data.map((item) => this.withCurrentJod(item)),
      meta: pageMetadata(total, query.page, query.pageSize),
    };
  }

  async findOne(id: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id },
      include: subscriptionInclude,
    });
    if (!subscription) throw new NotFoundException('Subscription not found.');
    return this.withCurrentJod(subscription);
  }

  async create(input: CreateSubscriptionDto, context: MutationContext) {
    // The canonical Renewal Date for a NEW subscription is always derived here, server-side, from
    // Start Date + Renewal Interval (calendar-month arithmetic) — never accepted from the caller
    // (see the comment on CreateSubscriptionDto). Since renewalIntervalMonths is required and
    // @Min(1)-validated, the result is always strictly after startDate — no separate
    // after-start-date check is needed the way update() needs one.
    const startDate = new Date(input.startDate);
    const renewalDate = addCalendarMonths(startDate, input.renewalIntervalMonths);
    const { identifiers, ...subscriptionInput } = input;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockCatalog(tx, input.customerId, input.serviceTypeId, input.servicePackageId, input.currency);
        const servicePackage = await this.requireParents(tx, input.customerId, input.serviceTypeId, input.servicePackageId);
        const currencyDefinition = await this.requireCurrency(tx, input.currency);
        const subscriptionCode = await this.subscriptionCode.next(tx, input.customerId);
        const subscription = await tx.subscription.create({
          data: {
            ...subscriptionInput,
            currency: currencyDefinition.code,
            currencyDefinitionCode: currencyDefinition.code,
            subscriptionCode,
            exchangeRateToJod: currencyDefinition.rateToJod,
            sellingPriceJod: currencyDefinition
              .rateToJod!.mul(input.sellingPrice)
              .toDecimalPlaces(3),
            exchangeRateEffectiveDate: currencyDefinition.effectiveDate,
            startDate,
            renewalDate,
            // Transitional mapping (Phase 2.2): `renewalDate` remains the field the renewal
            // engine reads; `currentTermEndDate` is the new, unambiguous name for the same
            // "when does the current term end" concept and is kept in lockstep here.
            currentTermEndDate: renewalDate,
            packageNameSnapshot: servicePackage?.name,
            packageSpecificationsSnapshot: servicePackage?.specifications ?? undefined,
            customPackage: servicePackage?.kind === 'CUSTOM_TEMPLATE',
            classificationStatus: servicePackage
              ? servicePackage.kind === 'CUSTOM_TEMPLATE'
                ? 'CUSTOM'
                : 'MATCHED_OFFICIAL'
              : 'UNCLASSIFIED',
            classificationEvidence: servicePackage
              ? { selectedByUser: context.actorId, packageCode: servicePackage.code }
              : undefined,
            identifiers: identifiers?.length ? { create: identifiers } : undefined,
          },
          include: subscriptionInclude,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'subscription.created',
            subjectType: 'Subscription',
            subjectId: subscription.id,
            newState: subscription,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return this.withCurrentJod(subscription);
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async update(id: string, input: UpdateSubscriptionDto, context: MutationContext) {
    const oldState = await this.findOne(id);

    // Renewal Date handling. "Modern" means an effective Renewal Interval is on record — either
    // the request is setting one now, or the existing row already has one; "legacy" means it is
    // (and remains) null, i.e. a historical subscription that predates this concept.
    //
    //   modern    + explicit renewalDate                -> REJECTED (BadRequestException). The
    //               interval already defines the one correct value; a caller must never be able to
    //               silently or explicitly override it with an unrelated date. This is an explicit
    //               contract, not a silent discard — the request fails outright rather than having
    //               its renewalDate quietly ignored.
    //   modern    + Start Date and/or Renewal Interval change (no renewalDate)  -> DERIVED.
    //   modern    + neither of the above (e.g. only price changes)             -> UNTOUCHED.
    //   legacy    + explicit renewalDate  -> accepted as-is (a direct historical correction —
    //               there is no interval to derive a canonical value from in the first place).
    //   legacy    + no explicit renewalDate -> UNTOUCHED, same as modern.
    //
    // `effectiveIntervalMonths == null` (nullish, not falsy) is deliberate: a stored/effective
    // interval of `0` is not a valid interval, but it is also not "no interval" — it must not be
    // treated as legacy just because it is falsy.
    // "Changed" means semantically different from the stored value, not merely "the field was
    // present in the request body". A form that echoes back the subscription's existing
    // startDate/renewalIntervalMonths unchanged (because the caller only meant to edit an
    // unrelated field) must not recalculate/normalize a historically-preserved renewalDate that
    // happens not to match calendar-canonical arithmetic exactly.
    const startDateChanged =
      input.startDate !== undefined &&
      new Date(input.startDate).getTime() !== oldState.startDate.getTime();
    const intervalChanged =
      input.renewalIntervalMonths !== undefined &&
      input.renewalIntervalMonths !== oldState.renewalIntervalMonths;
    const effectiveIntervalMonths = intervalChanged
      ? input.renewalIntervalMonths
      : oldState.renewalIntervalMonths;
    const isModern = effectiveIntervalMonths != null;

    if (isModern && input.renewalDate !== undefined) {
      throw new BadRequestException(
        'Renewal Date cannot be set directly for a subscription with a Renewal Interval. Change Start Date or Renewal Interval instead — Renewal Date is derived automatically.',
      );
    }

    let renewalDate: Date | undefined;
    if (isModern) {
      if (startDateChanged || intervalChanged) {
        const effectiveStartDate = input.startDate ? new Date(input.startDate) : oldState.startDate;
        renewalDate = addCalendarMonths(effectiveStartDate, effectiveIntervalMonths);
      }
    } else if (input.renewalDate) {
      renewalDate = new Date(input.renewalDate);
    }
    // Validate the FINAL effective combination, not just what changed — this catches the case
    // where Start Date moves alone with no interval available to recompute from and no explicit
    // renewalDate supplied either, which could otherwise silently leave Start Date on/after the
    // untouched old Renewal Date.
    const finalStartDate = input.startDate ? new Date(input.startDate) : oldState.startDate;
    const finalRenewalDate = renewalDate ?? oldState.renewalDate;
    this.validateDates(finalStartDate.toISOString(), finalRenewalDate.toISOString());

    if (input.serviceTypeId === null) throw new BadRequestException('Select an active service type or leave the existing type unchanged.');
    const typeChanged = input.serviceTypeId !== undefined && input.serviceTypeId !== oldState.serviceTypeId;
    const packageChanged = input.servicePackageId !== undefined && input.servicePackageId !== oldState.servicePackageId;
    const requestedType = input.serviceTypeId ?? oldState.serviceTypeId;
    const requestedPackage = input.servicePackageId === undefined ? oldState.servicePackageId : input.servicePackageId;
    if ((typeChanged || (packageChanged && requestedPackage)) && !requestedType) {
      throw new BadRequestException('Select an active service type before assigning a package.');
    }
    const priceChanged = input.sellingPrice !== undefined || input.currency !== undefined;
    const catalogChanged = typeChanged || (packageChanged && Boolean(requestedPackage));
    const sellingPrice = input.sellingPrice ?? oldState.sellingPrice.toString();
    const { identifiers, ...subscriptionInput } = input;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockCatalog(tx, oldState.customerId,
          catalogChanged ? requestedType ?? undefined : undefined,
          catalogChanged ? requestedPackage ?? undefined : undefined,
          priceChanged ? input.currency ?? oldState.currency : undefined);
        await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${id} FOR UPDATE`;
        const current = await tx.subscription.findUnique({ where: { id } });
        if (!current) throw new NotFoundException('Subscription not found.');
        if (current.updatedAt?.getTime() !== oldState.updatedAt?.getTime() ||
            current.customerId !== oldState.customerId || current.serviceTypeId !== oldState.serviceTypeId ||
            current.servicePackageId !== oldState.servicePackageId || current.currency !== oldState.currency ||
            current.currencyDefinitionCode !== oldState.currencyDefinitionCode)
          throw new ConflictException('Subscription changed. Reload before saving.');
        const servicePackage = catalogChanged && requestedType
          ? await this.requireParents(tx, oldState.customerId, requestedType, requestedPackage ?? undefined)
          : null;
        const currencyDefinition = priceChanged
          ? await this.requireCurrency(tx, input.currency ?? oldState.currency) : null;
        const data = {
          ...subscriptionInput,
          // Protect the immutable customer binding even for internal callers bypassing DTO validation.
          customerId: undefined,
          serviceTypeId: typeChanged ? input.serviceTypeId : undefined,
          serviceTypeNameSnapshot: typeChanged ? null : undefined,
          servicePackageId: packageChanged ? input.servicePackageId : undefined,
          currency: currencyDefinition?.code ?? input.currency,
          currencyDefinitionCode: currencyDefinition?.code,
          exchangeRateToJod: currencyDefinition?.rateToJod,
          sellingPriceJod: currencyDefinition?.rateToJod?.mul(sellingPrice).toDecimalPlaces(3),
          exchangeRateEffectiveDate: currencyDefinition?.effectiveDate,
          startDate: input.startDate ? new Date(input.startDate) : undefined,
          renewalDate,
          currentTermEndDate: renewalDate,
          packageNameSnapshot: packageChanged && servicePackage ? servicePackage.name : undefined,
          packageSpecificationsSnapshot: packageChanged && servicePackage
            ? (servicePackage.specifications ?? undefined) : undefined,
          customPackage: packageChanged && servicePackage
            ? servicePackage.kind === 'CUSTOM_TEMPLATE' : undefined,
          classificationStatus: packageChanged && servicePackage
            ? servicePackage.kind === 'CUSTOM_TEMPLATE'
              ? ('CUSTOM' as const) : ('MATCHED_OFFICIAL' as const)
            : undefined,
          classificationEvidence: packageChanged && servicePackage
            ? { selectedByUser: context.actorId, packageCode: servicePackage.code } : undefined,
          identifiers: identifiers ? { deleteMany: {}, create: identifiers } : undefined,
        };
        const subscription = await tx.subscription.update({
          where: { id },
          data,
          include: subscriptionInclude,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'subscription.updated',
            subjectType: 'Subscription',
            subjectId: subscription.id,
            oldState,
            newState: subscription,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return this.withCurrentJod(subscription);
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  // Cascade order mirrors CustomersService.deleteCustomer() exactly, scoped to one subscription
  // instead of a whole customer's worth: every dependent row that has an onDelete: Restrict FK back
  // to this subscription (directly, or via its RenewalCases) must be removed first, in dependency
  // order, since MySQL/Prisma won't cascade those automatically. Deleting one Subscription never
  // touches SubscriptionCodeSequence — there is no FK between them — so the customer's next
  // generated code correctly continues past this one rather than reusing its number.
  async remove(id: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      const initial = await tx.subscription.findUnique({ where: { id }, select: { customerId: true } });
      if (!initial) throw new NotFoundException('Subscription not found.');
      // Customer deletion, editing and final mail dispatch all take this parent
      // first. Do not rely on the optimizer's lock order for a joined SELECT.
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${initial.customerId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${id} FOR UPDATE`;
      const subscription = await tx.subscription.findUnique({
        where: { id },
        select: { id: true, subscriptionCode: true, name: true, customerId: true },
      });
      if (!subscription) throw new NotFoundException('Subscription not found.');
      if (subscription.customerId !== initial.customerId) throw new ConflictException('Subscription customer changed. Reload before deleting.');
      await tx.$queryRaw`SELECT id FROM renewal_cases WHERE subscription_id = ${id} FOR UPDATE`;

      const renewalCaseIds = (
        await tx.renewalCase.findMany({ where: { subscriptionId: id }, select: { id: true } })
      ).map((r) => r.id);

      await tx.invoice.updateMany({
        where: { sourceRenewalCaseId: { in: renewalCaseIds } },
        data: { sourceRenewalCaseId: null, renewalOfficialKey: null, revision: { increment: 1 } },
      });
      await tx.invoice.updateMany({
        where: { sourceSubscriptionId: id },
        data: { sourceSubscriptionId: null, activeDraftKey: null, revision: { increment: 1 } },
      });
      await tx.invoiceLine.updateMany({ where: { sourceSubscriptionId: id }, data: { sourceSubscriptionId: null } });

      const outbox = await tx.$queryRaw<LockedOutboxRow[]>`
        SELECT id, status, idempotency_key AS idempotencyKey, resend_of_id AS resendOfId,
          smtp_uncertain AS smtpUncertain, attempts, email_message_id AS emailMessageId
        FROM communication_outbox WHERE subscription_id = ${id} FOR UPDATE`;
      await deleteLockedOutboxRows(tx, this.audit, 'CommunicationOutbox', outbox, context.actorId);
      await tx.renewalEvaluationDecision.deleteMany({
        where: { renewalCaseId: { in: renewalCaseIds } },
      });
      await tx.renewalHold.deleteMany({ where: { renewalCaseId: { in: renewalCaseIds } } });
      await tx.renewalCase.deleteMany({ where: { subscriptionId: id } });
      await tx.legacyImportSubscriptionLink.deleteMany({ where: { subscriptionId: id } });
      await tx.subscriptionIdentifier.deleteMany({ where: { subscriptionId: id } });
      await tx.subscriptionConnection.deleteMany({ where: { subscriptionId: id } });

      await tx.subscription.delete({ where: { id } });

      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'subscription.deleted',
          subjectType: 'Subscription',
          subjectId: id,
          oldState: subscription,
          newState: { deleted: true },
          ipAddress: context.ipAddress,
        },
        tx,
      );

      return { id, deleted: true };
    }, { isolationLevel: 'ReadCommitted' });
  }

  private withCurrentJod<
    T extends {
      sellingPrice: { toString(): string };
      currencyDefinition: {
        rateToJod: {
          mul(value: string): { toDecimalPlaces(decimalPlaces: number): unknown };
        } | null;
        effectiveDate: Date | null;
      } | null;
    },
  >(subscription: T) {
    const currentRate = subscription.currencyDefinition?.rateToJod ?? null;
    return {
      ...subscription,
      currentExchangeRateToJod: currentRate,
      currentExchangeRateEffectiveDate: subscription.currencyDefinition?.effectiveDate ?? null,
      currentSellingPriceJod: currentRate
        ? currentRate.mul(subscription.sellingPrice.toString()).toDecimalPlaces(3)
        : null,
    };
  }

  private async lockCatalog(tx: Prisma.TransactionClient, customerId: string, serviceTypeId?: string, servicePackageId?: string, currency?: string) {
    await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
    if (serviceTypeId) await tx.$queryRaw`SELECT id FROM service_types WHERE id = ${serviceTypeId} FOR UPDATE`;
    if (currency) await tx.$queryRaw`SELECT code FROM currencies WHERE code = ${currency.trim().toUpperCase()} FOR UPDATE`;
    if (servicePackageId) await tx.$queryRaw`SELECT id FROM service_packages WHERE id = ${servicePackageId} FOR UPDATE`;
  }

  private async requireCurrency(tx: Prisma.TransactionClient, code: string) {
    const currency = await tx.currency.findUnique({
      where: { code: code.trim().toUpperCase() },
    });
    if (!currency?.active || !currency.rateToJod || !currency.effectiveDate) {
      throw new BadRequestException(
        'Select an active currency with a configured JOD exchange rate.',
      );
    }
    return currency;
  }

  private validateDates(startDate: string, renewalDate: string): void {
    if (new Date(startDate) >= new Date(renewalDate)) {
      throw new BadRequestException('Renewal date must be after start date.');
    }
  }

  private async requireParents(
    tx: Prisma.TransactionClient,
    customerId: string,
    serviceTypeId: string,
    servicePackageId?: string,
  ) {
    const [customer, serviceType, servicePackage] = await Promise.all([
      tx.customer.findUnique({ where: { id: customerId }, select: { status: true } }),
      tx.serviceType.findUnique({
        where: { id: serviceTypeId },
        select: { active: true },
      }),
      servicePackageId
        ? tx.servicePackage.findUnique({
            where: { id: servicePackageId },
            select: {
              id: true,
              code: true,
              name: true,
              kind: true,
              specifications: true,
              serviceTypeId: true,
              active: true,
            },
          })
        : null,
    ]);
    if (!customer) throw new BadRequestException('Customer does not exist.');
    if (!serviceType?.active) throw new BadRequestException('An active Service Type is required.');
    if (
      servicePackageId &&
      (!servicePackage?.active || servicePackage.serviceTypeId !== serviceTypeId)
    ) {
      throw new BadRequestException('Select an active package belonging to the Service Type.');
    }
    return servicePackage;
  }
}
