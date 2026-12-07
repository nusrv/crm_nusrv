import { deleteLockedOutboxRows, type LockedOutboxRow } from '../mail/local-outbox-deletion';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { pageMetadata } from '../../common/page-query.dto';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType, CustomerStatus, SubscriptionStatus } from '../../generated/prisma/enums';
import { CustomerCodeService } from './customer-code.service';
import { CustomerEmailResolutionService } from './customer-email-resolution.service';
import type {
  CreateCustomerContactDto,
  CreateCustomerDto,
  CustomerListQueryDto,
  UpdateCustomerContactDto,
  UpdateCustomerDto,
} from './customers.dto';

const customerInclude = {
  billingEntity: { select: { id: true, code: true, name: true, active: true } },
  contacts: { orderBy: { createdAt: 'asc' as const } },
  _count: { select: { subscriptions: true } },
} as const;

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customerCode: CustomerCodeService,
    private readonly emailResolution: CustomerEmailResolutionService,
  ) {}

  async list(query: CustomerListQueryDto) {
    const search = query.search?.trim();
    const where = {
      billingEntityId: query.billingEntityId,
      status: query.status,
      createdAt:
        query.createdFrom || query.createdTo
          ? {
              gte: query.createdFrom ? new Date(query.createdFrom) : undefined,
              lte: query.createdTo ? new Date(query.createdTo) : undefined,
            }
          : undefined,
      // No `mode: 'insensitive'` here: that filter is Postgres/MongoDB-only and Prisma throws a
      // validation error for it against a mysql datasource. MariaDB's utf8mb4_unicode_ci columns
      // are already case-insensitive by collation, so a plain `contains` is sufficient.
      ...(search
        ? {
            OR: [
              { customerCode: { contains: search } },
              { nameEn: { contains: search } },
              { nameAr: { contains: search } },
              { primaryEmail: { contains: search } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        include: customerInclude,
        orderBy: [{ sourceSequence: 'asc' }, { createdAt: 'asc' }, { customerCode: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return { data, meta: pageMetadata(total, query.page, query.pageSize) };
  }

  async findOne(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        ...customerInclude,
        subscriptions: {
          include: { serviceType: true, _count: { select: { connections: true } } },
          orderBy: { renewalDate: 'asc' },
        },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found.');
    // primaryEmail (the scalar) is kept for backward compatibility but can be stale — see
    // CustomerEmailResolutionService. effectivePrimaryEmail is the authoritative answer to "what
    // would actually be used as this customer's primary recipient right now", so the UI can tell a
    // valid active primary apart from a customer with no valid primary recipient, rather than
    // presenting the possibly-stale scalar as if it were still current.
    const effectivePrimaryEmail = await this.emailResolution.resolvePrimaryRecipient(id);
    return { ...customer, effectivePrimaryEmail };
  }

  async create(input: CreateCustomerDto, context: MutationContext) {
    await this.requireActiveBillingEntity(input.billingEntityId);
    const { phoneCountryCallingCode, ...customerData } = input;
    if (
      input.phone &&
      (!phoneCountryCallingCode || !input.phone.startsWith(phoneCountryCallingCode))
    ) {
      throw new BadRequestException('Phone must start with its country calling code.');
    }
    // Both are inserted as separate rows keyed on (customerId, email); an identical pair would
    // hit that unique constraint and surface as an opaque "record already exists" conflict.
    if (input.secondaryEmail && input.secondaryEmail === input.primaryEmail) {
      throw new BadRequestException('Secondary email must be different from the primary email.');
    }
    if (!input.nameEn?.trim() && !input.nameAr?.trim()) {
      throw new BadRequestException(
        'Provide a Customer Name in English, Arabic, or both — it cannot be empty in both languages.',
      );
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockActiveBillingEntity(tx, input.billingEntityId);
        const sourceSequence = await this.nextSourceSequence(tx);
        const customerCode = await this.customerCode.next(tx, input.billingEntityId);
        const customer = await tx.customer.create({
          data: {
            ...customerData,
            billingEntityLiveId: input.billingEntityId,
            customerCode,
            sourceSequence,
            emailAddresses: {
              create: [
                {
                  email: input.primaryEmail,
                  holderName: input.contactName,
                  role: 'PRIMARY',
                  label: 'Primary',
                  primary: true,
                },
                ...(input.secondaryEmail
                  ? [
                      {
                        email: input.secondaryEmail,
                        holderName: input.contactName,
                        role: 'OTHER' as const,
                        label: 'Secondary',
                        primary: false,
                      },
                    ]
                  : []),
              ],
            },
            phoneNumbers:
              input.phone && phoneCountryCallingCode
                ? {
                    create: {
                      phoneNumber: input.phone,
                      countryCallingCode: phoneCountryCallingCode,
                      holderName: input.contactName,
                      role: 'PRIMARY',
                      label: 'Primary',
                      primary: true,
                    },
                  }
                : undefined,
          },
          include: customerInclude,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'customer.created',
            subjectType: 'Customer',
            subjectId: customer.id,
            newState: customer,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return customer;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async update(id: string, input: UpdateCustomerDto, context: MutationContext) {
    if (input.billingEntityId === null) throw new BadRequestException('Select an active issuer or leave the current assignment unchanged.');
    if (input.billingEntityId) await this.requireActiveBillingEntity(input.billingEntityId);
    const { phoneCountryCallingCode, ...customerData } = input;
    // UpdateCustomerDto never carries `status` (see customers.dto.ts) — this generic edit path can
    // never change lifecycle status or trigger the subscription-suspend cascade. That is exclusively
    // the job of deactivate()/reactivate() below, via the shared setStatus() helper.
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Lock the requested live issuer before writing the customer, just as issuer retirement does.
        // Unrelated edits remain possible even when the historical issuer has been removed.
        if (input.billingEntityId) await this.lockActiveBillingEntity(tx, input.billingEntityId);
        await this.lockContactCustomer(tx, id);
        const oldState = await tx.customer.findUnique({ where: { id }, include: customerInclude });
        if (!oldState) throw new NotFoundException('Customer not found.');
        // Only re-validate the calling-code prefix when the phone value is actually changing.
        // phoneCountryCallingCode is not persisted on this model (it only confirms consistency at
        // write time), so re-submitting an unchanged phone from form defaults must not require the
        // caller to retype the calling code on every unrelated edit.
        if (
          input.phone &&
          input.phone !== oldState.phone &&
          (!phoneCountryCallingCode || !input.phone.startsWith(phoneCountryCallingCode))
        ) {
          throw new BadRequestException('Phone must start with its country calling code.');
        }
        const effectiveNameEn = input.nameEn !== undefined ? input.nameEn : oldState.nameEn;
        const effectiveNameAr = input.nameAr !== undefined ? input.nameAr : oldState.nameAr;
        if (!effectiveNameEn?.trim() && !effectiveNameAr?.trim()) {
          throw new BadRequestException(
            'Provide a Customer Name in English, Arabic, or both — it cannot be empty in both languages.',
          );
        }
        const customer = await tx.customer.update({
          where: { id },
          data: { ...customerData, status: undefined, customerCode: undefined, primaryEmail: undefined, billingEntityLiveId: input.billingEntityId, billingEntityNameSnapshot: input.billingEntityId ? null : undefined },
          include: customerInclude,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'customer.updated',
            subjectType: 'Customer',
            subjectId: customer.id,
            oldState,
            newState: customer,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return customer;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async createContact(
    customerId: string,
    input: CreateCustomerContactDto,
    context: MutationContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockContactCustomer(tx, customerId);
      const contact = await tx.customerContact.create({ data: { ...input, customerId } });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.contact_created',
          subjectType: 'CustomerContact',
          subjectId: contact.id,
          newState: contact,
          metadata: { customerId },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return contact;
    });
  }

  async updateContact(
    customerId: string,
    contactId: string,
    input: UpdateCustomerContactDto,
    context: MutationContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockContactCustomer(tx, customerId);
      const oldState = await tx.customerContact.findFirst({ where: { id: contactId, customerId } });
      if (!oldState) throw new NotFoundException('Customer contact not found.');
      const contact = await tx.customerContact.update({ where: { id: contactId }, data: input });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.contact_updated',
          subjectType: 'CustomerContact',
          subjectId: contact.id,
          oldState,
          newState: contact,
          metadata: { customerId },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return contact;
    });
  }

  async deleteContact(customerId: string, contactId: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockContactCustomer(tx, customerId);
      const record = await tx.customerContact.findFirst({ where: { id: contactId, customerId } });
      if (!record) throw new NotFoundException('Customer contact not found.');
      // Independent email/phone records survive; their optional contact link is SetNull.
      // Never delete a separately managed communication address as a side effect.
      await tx.customerContact.delete({ where: { id: contactId } });
      await this.audit.record({
        actorType: ActorType.USER, actorId: context.actorId, eventKey: 'customer.contact_deleted',
        subjectType: 'CustomerContact', subjectId: contactId, oldState: record,
        newState: { deleted: true }, metadata: { customerId }, ipAddress: context.ipAddress,
      }, tx);
      return { id: contactId, deleted: true };
    });
  }

  private async lockContactCustomer(tx: Prisma.TransactionClient, customerId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Customer not found.');
  }

  async deactivate(id: string, context: MutationContext) {
    return this.setStatus(id, CustomerStatus.INACTIVE, context);
  }

  async reactivate(id: string, context: MutationContext) {
    return this.setStatus(id, CustomerStatus.ACTIVE, context);
  }

  // The one, dedicated place Customer.status is ever changed — deliberately not reachable through
  // the generic update() edit form (see UpdateCustomerDto). Both directions go through here so the
  // suspend-cascade rule below has exactly one implementation.
  private async setStatus(id: string, status: CustomerStatus, context: MutationContext) {
    const oldState = await this.prisma.customer.findUnique({
      where: { id },
      include: customerInclude,
    });
    if (!oldState) throw new NotFoundException('Customer not found.');
    if (oldState.status === status) {
      throw new BadRequestException(`Customer is already ${status}.`);
    }
    // Deactivating a customer must suspend every one of its currently ACTIVE subscriptions so they
    // immediately stop generating renewal reminders (enforced independently and defensively by the
    // renewal engine's own query, not only by this cascade). Reactivating a customer intentionally
    // does NOT reverse this: a subscription may have been suspended for an unrelated reason before
    // the customer was deactivated, so blindly restoring everything to ACTIVE on reactivation could
    // wrongly reactivate a subscription that should stay suspended. Subscription reactivation
    // remains a deliberate, individual, manual action. This is an internal CRM-level lifecycle rule
    // only — it never calls Plesk/SmarterMail and never requires IT/Technical-Action approval.
    const suspendingSubscriptions = status === CustomerStatus.INACTIVE;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const customer = await tx.customer.update({
          where: { id },
          data: { status },
          include: customerInclude,
        });
        const suspended = suspendingSubscriptions
          ? await tx.subscription.updateMany({
              where: { customerId: id, status: SubscriptionStatus.ACTIVE },
              data: { status: SubscriptionStatus.SUSPENDED },
            })
          : null;
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'customer.status_changed',
            subjectType: 'Customer',
            subjectId: customer.id,
            oldState,
            newState: customer,
            metadata: suspended ? { subscriptionsSuspended: suspended.count } : undefined,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return customer;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async deleteCustomer(id: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE customer_id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT r.id FROM renewal_cases r JOIN subscriptions s ON s.id = r.subscription_id WHERE s.customer_id = ${id} FOR UPDATE`;
      const customer = await tx.customer.findUnique({
        where: { id },
        select: { id: true, customerCode: true, nameEn: true, nameAr: true },
      });
      if (!customer) throw new NotFoundException('Customer not found.');

      const subscriptionIds = (
        await tx.subscription.findMany({ where: { customerId: id }, select: { id: true } })
      ).map((s) => s.id);

      const renewalCaseIds = (
        await tx.renewalCase.findMany({
          where: { subscriptionId: { in: subscriptionIds } },
          select: { id: true },
        })
      ).map((r) => r.id);

      // Invoice snapshots are independent documents. Disconnect deleted records without
      // implicitly deleting invoices the administrator did not select.
      await tx.invoice.updateMany({ where: { customerId: id }, data: { customerId: null, revision: { increment: 1 } } });
      await tx.invoice.updateMany({
        where: { sourceRenewalCaseId: { in: renewalCaseIds } },
        data: { sourceRenewalCaseId: null, renewalOfficialKey: null, revision: { increment: 1 } },
      });
      await tx.invoice.updateMany({
        where: { sourceSubscriptionId: { in: subscriptionIds } },
        data: { sourceSubscriptionId: null, activeDraftKey: null, revision: { increment: 1 } },
      });
      await tx.invoiceLine.updateMany({
        where: { sourceSubscriptionId: { in: subscriptionIds } }, data: { sourceSubscriptionId: null },
      });

      const outbox = await tx.$queryRaw<LockedOutboxRow[]>`
        SELECT id, status, idempotency_key AS idempotencyKey, resend_of_id AS resendOfId,
          smtp_uncertain AS smtpUncertain, attempts, email_message_id AS emailMessageId
        FROM communication_outbox WHERE customer_id = ${id} FOR UPDATE`;
      await deleteLockedOutboxRows(tx, this.audit, 'CommunicationOutbox', outbox, context.actorId);
      await tx.renewalEvaluationDecision.deleteMany({
        where: { renewalCaseId: { in: renewalCaseIds } },
      });
      await tx.renewalHold.deleteMany({ where: { renewalCaseId: { in: renewalCaseIds } } });
      await tx.renewalCase.deleteMany({ where: { subscriptionId: { in: subscriptionIds } } });
      await tx.legacyImportSubscriptionLink.deleteMany({
        where: { subscriptionId: { in: subscriptionIds } },
      });
      await tx.subscriptionIdentifier.deleteMany({
        where: { subscriptionId: { in: subscriptionIds } },
      });
      await tx.subscriptionConnection.deleteMany({
        where: { subscriptionId: { in: subscriptionIds } },
      });
      await tx.subscription.deleteMany({ where: { customerId: id } });
      await tx.customerContact.deleteMany({ where: { customerId: id } });
      await tx.customerEmailAddress.deleteMany({ where: { customerId: id } });
      await tx.customerPhoneNumber.deleteMany({ where: { customerId: id } });

      await tx.legacyImportRow.updateMany({
        where: { approvedCustomerId: id },
        data: {
          approvedCustomerId: null,
          approvedById: null,
          approvedAt: null,
          status: 'REQUIRES_MANUAL_REVIEW',
        },
      });
      await tx.legacyImportRow.updateMany({
        where: { candidateCustomerId: id },
        data: { candidateCustomerId: null },
      });

      await tx.customer.delete({ where: { id } });

      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.deleted',
          subjectType: 'Customer',
          subjectId: id,
          oldState: customer,
          newState: { deleted: true },
          metadata: { deletedSubscriptions: subscriptionIds.length },
          ipAddress: context.ipAddress,
        },
        tx,
      );

      return { id, deleted: true, deletedSubscriptions: subscriptionIds.length };
    });
  }

  private async nextSourceSequence(tx: Prisma.TransactionClient): Promise<number> {
    const highest = await tx.customer.aggregate({ _max: { sourceSequence: true } });
    return (highest._max.sourceSequence ?? 0) + 1;
  }

  private async lockActiveBillingEntity(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM billing_entities WHERE id = ${id} AND active = TRUE FOR UPDATE`;
    if (rows.length !== 1) throw new BadRequestException('An active Billing Entity is required.');
  }

  private async requireActiveBillingEntity(id: string): Promise<void> {
    const entity = await this.prisma.billingEntity.findUnique({
      where: { id },
      select: { active: true },
    });
    if (!entity?.active) throw new BadRequestException('An active Billing Entity is required.');
  }
}
