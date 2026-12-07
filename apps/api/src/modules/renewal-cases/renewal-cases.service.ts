import { requireCurrentOperator } from '../../identity/current-operator';
import { deleteLockedOutboxRows, type LockedOutboxRow } from '../mail/local-outbox-deletion';
import { summarizeSmtpEvidence } from '../mail/smtp-evidence-summary';
import { projectReminderState } from './reminder-state';
import { mailWorkersPaused } from '../mail/mail-worker-maintenance';
import { readMailWorkerObservations } from '../mail/mail-worker-observation.service';
import { ConfigService } from '@nestjs/config';
import { proposedRenewalPeriod } from './renewal-period';
import { lockAcceptedRenewal } from './accepted-renewal-invoice';
import { isVerifiedOfficialInvoice } from '../invoices/official-invoice-eligibility';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { pageMetadata } from '../../common/page-query.dto';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType, CustomerDecision, RenewalCaseStatus } from '../../generated/prisma/enums';
import { BusinessTimeService } from '../../time/business-time.service';
import { ClockService } from '../../time/clock.service';
import {
  CreateRenewalHoldDto,
  RenewalCaseListQueryDto,
  RenewalHoldFilter,
} from './renewal-cases.dto';
import { applyRenewalCaseTransition, assertLegalRenewalCaseTransition } from './renewal-transition-policy';

// Resolved/dead-end states: a case here is no longer "in flight", so manual workflow actions
// (mark awaiting customer / accepted / do-not-renew / fulfilled) refuse to fire from any of them,
// and the Renewals overview's due/overdue counts exclude them regardless of their dueDate.
// Exported for Slice C's mail-inbound-correlation.service.ts (§21 terminal-case reply handling) —
// the single source of truth for "is this RenewalCase resolved/dead-end", reused rather than
// re-declared to avoid the two lists silently drifting apart.
export const TERMINAL_STATUSES: RenewalCaseStatus[] = [
  RenewalCaseStatus.CLOSED,
  RenewalCaseStatus.FULFILLED,
  RenewalCaseStatus.REJECTED,
  RenewalCaseStatus.DO_NOT_RENEW,
];

const renewalCaseInclude = {
  invoices: {
    select: {
      id: true,
      status: true,
      internalReference: true,
      fawtaraInvoiceNumber: true,
      renewalOfficialKey: true,
    },
  },
  emailMessages: { where: { direction: 'INBOUND' as const }, orderBy: { occurredAt: 'desc' as const }, take: 20, select: { id: true, reviewedAt: true, occurredAt: true, threadId: true, classificationStatus: true, inReplyTo: true, references: true } },
  subscription: {
    include: {
      customer: {
        select: {
          id: true,
          customerCode: true,
          nameEn: true,
          nameAr: true,
          contactName: true,
          primaryEmail: true,
          phone: true,
          billingEntityNameSnapshot: true,
          billingEntity: { select: { id: true, code: true, name: true } },
        },
      },
      serviceType: { select: { id: true, code: true, name: true } },
      servicePackage: { select: { id: true, name: true } },
    },
  },
  holds: { orderBy: { createdAt: 'desc' as const } },
  // Cheap operational signal for the list view (bounded to one extra row per case, no N+1):
  // the single most recent outbox message tells us "not sent / queued / delivered / failed"
  // without pulling the full history, which the detail view fetches separately.
  communicationOutbox: {
    where: { audience: 'CUSTOMER' as const, purpose: 'REMINDER', manualApprovedBy: { not: null } },
    orderBy: [{ queuedAt: 'desc' as const }, { id: 'desc' as const }],
    take: 1,
    select: { id: true, status: true, queuedAt: true, audience: true, smtpUncertain: true, smtpRetrySafe: true,
      attempts: true, lastError: true, emailMessage: { select: { threadId: true, externalMessageId: true } } },
  },
  _count: { select: { communicationOutbox: { where: { audience: 'CUSTOMER' as const } }, emailMessages: { where: { direction: 'INBOUND' as const, reviewedAt: null } } } },
} satisfies Prisma.RenewalCaseInclude;

@Injectable()
export class RenewalCasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly businessTime: BusinessTimeService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async remove(id: string, context: MutationContext) {
    const initial = await this.prisma.renewalCase.findUnique({ where: { id }, select: { subscriptionId: true } });
    if (!initial) throw new NotFoundException('Renewal case not found.');
    return this.prisma.$transaction(async (tx) => {
      // Same subscription-first ordering as renewal reconciliation and fulfillment.
      const subscriptions = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM subscriptions WHERE id = ${initial.subscriptionId} FOR UPDATE`;
      if (!subscriptions.length) throw new NotFoundException('Subscription not found.');
      const cases = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM renewal_cases WHERE id = ${id} AND subscription_id = ${initial.subscriptionId} FOR UPDATE`;
      if (!cases.length) throw new NotFoundException('Renewal case not found.');
      const outbox = await tx.$queryRaw<LockedOutboxRow[]>`
        SELECT id, status, idempotency_key AS idempotencyKey, resend_of_id AS resendOfId,
          smtp_uncertain AS smtpUncertain, attempts, email_message_id AS emailMessageId
        FROM communication_outbox WHERE renewal_case_id = ${id} FOR UPDATE`;
      await deleteLockedOutboxRows(tx, this.audit, 'CommunicationOutbox', outbox, context.actorId);
      const record = await tx.renewalCase.findUnique({ where: { id } });
      if (!record) throw new NotFoundException('Renewal case not found.');
      // Retain the independently issued invoice and its immutable snapshots.
      const invoices = await tx.invoice.updateMany({
        where: { sourceRenewalCaseId: id },
        data: { sourceRenewalCaseId: null, renewalOfficialKey: null, revision: { increment: 1 } },
      });
      // The canonical EmailMessage, SMTP attempt evidence, audit and thread survive.
      await tx.renewalHold.deleteMany({ where: { renewalCaseId: id } });
      await tx.renewalEvaluationDecision.deleteMany({ where: { renewalCaseId: id } });
      await tx.renewalCase.delete({ where: { id } });
      // The audit ledger doubles as a durable cycle suppression marker; the subscription
      // date never changes and a later, different due date remains independently eligible.
      await this.audit.record({
        actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.case.deleted',
        subjectType: 'RenewalCycle', subjectId: `${record.subscriptionId}:${record.dueDate.toISOString().slice(0, 10)}`,
        oldState: record, newState: { deleted: true }, metadata: {
          renewalCaseId: id, detachedInvoices: invoices.count,
          removedOutbox: outbox.map(row => ({ id: row.id, status: row.status, smtpUncertain: Boolean(row.smtpUncertain) })),
        }, ipAddress: context.ipAddress,
      }, tx);
      return { id, deleted: true };
    });
  }

  async list(query: RenewalCaseListQueryDto) {
    const now = this.clock.now();
    const search = query.search?.trim();
    const activeHold = {
      active: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    };
    const dueDate =
      query.daysBeforeDue !== undefined
        ? this.businessTime.addBusinessDays(now, query.daysBeforeDue)
        : query.dueFrom || query.dueTo
          ? {
              gte: query.dueFrom ? new Date(query.dueFrom) : undefined,
              lte: query.dueTo ? new Date(query.dueTo) : undefined,
            }
          : undefined;
    const where = {
      dueDate,
      status: query.status,
      subscription: {
        customerId: query.customerId,
        serviceTypeId: query.serviceTypeId,
        servicePackageId: query.servicePackageId,
        ...(query.billingEntityId ? { customer: { billingEntityId: query.billingEntityId } } : {}),
        // No `mode: 'insensitive'` here: that filter is Postgres/MongoDB-only and Prisma throws a
        // validation error for it against a mysql datasource. MariaDB's utf8mb4_unicode_ci
        // columns are already case-insensitive by collation, so a plain `contains` is sufficient.
        ...(search
          ? {
              OR: [
                { subscriptionCode: { contains: search } },
                { name: { contains: search } },
                { customer: { nameEn: { contains: search } } },
                { customer: { nameAr: { contains: search } } },
                { customer: { customerCode: { contains: search } } },
              ],
            }
          : {}),
      },
      holds:
        query.holdStatus === RenewalHoldFilter.ACTIVE
          ? { some: activeHold }
          : query.holdStatus === RenewalHoldFilter.NONE
            ? { none: activeHold }
            : undefined,
    };
    const [data, total] = await Promise.all([
      this.prisma.renewalCase.findMany({
        where,
        include: renewalCaseInclude,
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.renewalCase.count({ where }),
    ]);
    const [summaries, observations] = await Promise.all([this.reminderSummaries(data.map(row => row.id)), readMailWorkerObservations(this.prisma)]);
    const worker = observations.find(item => item.channel === 'REMINDER');
    return { data: data.map(row => {
      const summary = summaries.get(row.id);
      const latest = row.communicationOutbox[0];
      const acceptedAt = latest && summary && summary.latestId === latest.id ? summary.latestAcceptedAt : null;
      const reminderState = projectReminderState(latest, acceptedAt ?? null, row.emailMessages,
        mailWorkersPaused(this.config?.get<string>('MAIL_WORKERS_PAUSED')), worker?.state);
      // Detailed error text is retained in communication history, not the list.
      const communicationOutbox = row.communicationOutbox.map(({ status, queuedAt, audience, smtpUncertain }) => ({ status, queuedAt, audience, smtpUncertain }));
      const emailMessages = row.emailMessages.map(({ id, reviewedAt, occurredAt, threadId, classificationStatus }) => ({ id, reviewedAt, occurredAt, threadId, classificationStatus }));
      return { ...row, emailMessages, communicationOutbox, unreadReplyCount: row._count.emailMessages,
        reminderSummary: summary ?? { acceptedCount: 0, lastAcceptedAt: null }, reminderState };
    }), meta: pageMetadata(total, query.page, query.pageSize), asOf: now.toISOString() };
  }

  /**
   * Overview counts for the Renewals page's summary cards. Deliberately independent of the
   * table's own filters — this reflects the overall renewal-case landscape, not the current
   * search/status selection, the same way a dashboard header would. Excludes resolved/dead-end
   * cases (see TERMINAL_STATUSES) from the due/overdue buckets: a FULFILLED or DO_NOT_RENEW case
   * is no longer "due" in an operational sense no matter what its stored dueDate says.
   */
  async summary() {
    const now = this.clock.now();
    const today = this.businessTime.businessDate(now);
    const in7Days = this.businessTime.addBusinessDays(now, 7);
    const in30Days = this.businessTime.addBusinessDays(now, 30);
    const activeHold = {
      active: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    };
    const notTerminal = { status: { notIn: TERMINAL_STATUSES } };
    const [dueWithin7Days, dueWithin30Days, overdue, awaitingCustomer, onHold] = await Promise.all([
      this.prisma.renewalCase.count({
        where: { ...notTerminal, dueDate: { gte: today, lte: in7Days } },
      }),
      this.prisma.renewalCase.count({
        where: { ...notTerminal, dueDate: { gte: today, lte: in30Days } },
      }),
      this.prisma.renewalCase.count({
        where: { ...notTerminal, dueDate: { lt: today } },
      }),
      this.prisma.renewalCase.count({
        where: { status: RenewalCaseStatus.AWAITING_CUSTOMER },
      }),
      this.prisma.renewalCase.count({ where: { holds: { some: activeHold } } }),
    ]);
    return { dueWithin7Days, dueWithin30Days, overdue, awaitingCustomer, onHold };
  }

  async findOne(id: string) {
    const record = await this.prisma.renewalCase.findUnique({
      where: { id },
      include: {
        ...renewalCaseInclude,
        communicationOutbox: { orderBy: { queuedAt: 'desc' }, take: 100 },
        invoices: true,
      },
    });
    if (!record) throw new NotFoundException('Renewal Case not found.');
    const summaries = await this.reminderSummaries([id]);
    return { ...record, invoices: record.invoices.map(invoice => ({ id: invoice.id, status: invoice.status, internalReference: invoice.internalReference, fawtaraInvoiceNumber: invoice.fawtaraInvoiceNumber, renewalOfficialKey: invoice.renewalOfficialKey, verifiedOfficial: isVerifiedOfficialInvoice(invoice) })), unreadReplyCount: record._count.emailMessages, reminderSummary: summaries.get(id) ?? { acceptedCount: 0, lastAcceptedAt: null } };
  }

  private async reminderSummaries(caseIds: string[]) {
    type Summary = { acceptedCount: number; lastAcceptedAt: Date | null; limited: boolean; latestId: string | null; latestAcceptedAt: Date | null };
    const result = new Map<string, Summary>(caseIds.map(id => [id, { acceptedCount: 0, lastAcceptedAt: null, limited: false, latestId: null, latestAcceptedAt: null }]));
    if (!caseIds.length) return result;
    // Bounded batched reads: avoid a sequential audit lookup for every reminder.
    const rows = await this.prisma.communicationOutbox.findMany({
      where: { renewalCaseId: { in: caseIds }, audience: 'CUSTOMER', purpose: 'REMINDER', manualApprovedBy: { not: null } },
      orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }], take: 2001,
      select: { id: true, renewalCaseId: true },
    });
    for (const row of rows.slice(0, 2000)) {
      const summary = result.get(row.renewalCaseId);
      if (summary && !summary.latestId) summary.latestId = row.id;
    }
    if (rows.length > 2000) for (const summary of result.values()) summary.limited = true;
    for (let offset = 0; offset < Math.min(rows.length, 2000); offset += 50) {
      const batch = rows.slice(offset, Math.min(offset + 50, 2000));
      const events = await this.prisma.auditEvent.findMany({
        where: { subjectType: 'CommunicationOutbox', subjectId: { in: batch.map(row => row.id) }, eventKey: { in: ['mail.send.attempt_started', 'mail.send.succeeded', 'mail.send.partial_acceptance'] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { subjectId: true, actorType: true, eventKey: true, metadata: true, createdAt: true },
        take: 5001,
      });
      if (events.length > 5000) {
        for (const row of batch) { const summary = result.get(row.renewalCaseId); if (summary) summary.limited = true; }
        continue;
      }
      const grouped = new Map<string, typeof events>();
      for (const event of events) {
        if (!event.subjectId) continue;
        const existing = grouped.get(event.subjectId) ?? [];
        existing.push(event);
        grouped.set(event.subjectId, existing);
      }
      for (const row of batch) {
        const summary = result.get(row.renewalCaseId);
        if (!summary) continue;
        const history = grouped.get(row.id) ?? [];
        const evidence = summarizeSmtpEvidence('CommunicationOutbox', history, history.length > 100);
        if (evidence.state === 'REVIEW_REQUIRED') summary.limited = true;
        if (evidence.state !== 'SMTP_ACCEPTED') continue;
        const accepted = history.find(event => event.eventKey === 'mail.send.succeeded');
        if (!accepted) continue;
        summary.acceptedCount += 1;
        if (summary.latestId === row.id) summary.latestAcceptedAt = accepted.createdAt;
        if (!summary.lastAcceptedAt || accepted.createdAt > summary.lastAcceptedAt) summary.lastAcceptedAt = accepted.createdAt;
      }
    }
    return result;
  }

  async createHold(id: string, input: CreateRenewalHoldDto, context: MutationContext) {
    const renewalCase = await this.prisma.renewalCase.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!renewalCase) throw new NotFoundException('Renewal Case not found.');
    const reason = input.reason.trim();
    if (reason.length < 3) throw new BadRequestException('Hold reason is required.');
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && expiresAt <= this.clock.now()) {
      throw new BadRequestException('Hold expiration must be in the future.');
    }
    return this.prisma.$transaction(async (tx) => {
      await requireCurrentOperator(tx, context.actorId);
      const hold = await tx.renewalHold.create({
        data: {
          renewalCaseId: id,
          reason,
          stopsCustomerReminders: input.stopsCustomerReminders,
          stopsInternalNotifications: input.stopsInternalNotifications,
          expiresAt,
          createdById: context.actorId,
        },
      });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'renewal.hold.created',
          subjectType: 'RenewalHold',
          subjectId: hold.id,
          newState: hold,
          metadata: { renewalCaseId: id },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return hold;
    });
  }

  async releaseHold(caseId: string, holdId: string, context: MutationContext) {
    const oldState = await this.prisma.renewalHold.findFirst({
      where: { id: holdId, renewalCaseId: caseId },
    });
    if (!oldState) throw new NotFoundException('Renewal hold not found.');
    if (!oldState.active) throw new ConflictException('Renewal hold is already released.');
    return this.prisma.$transaction(async (tx) => {
      await requireCurrentOperator(tx, context.actorId);
      const hold = await tx.renewalHold.update({
        where: { id: holdId },
        data: { active: false, releasedById: context.actorId, releasedAt: this.clock.now() },
      });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'renewal.hold.released',
          subjectType: 'RenewalHold',
          subjectId: hold.id,
          oldState,
          newState: hold,
          metadata: { renewalCaseId: caseId },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return hold;
    });
  }

  // Four intentional, single-purpose business actions — not a generic status editor. Each only
  // fires from a non-terminal state (see TERMINAL_STATUSES) and sets the one matching timestamp
  // field the schema already has for that decision (acceptedAt / doNotRenewAt / fulfilledAt),
  // exactly like createHold/releaseHold above set their own dedicated fields. Phase 3's
  // invoice/payment/collection states are deliberately not exposed here — that workflow remains
  // locked and unbuilt; these four are the ones the current Phase 2 domain model already supports.

  async markAwaitingCustomer(id: string, context: MutationContext) {
    void context;
    if (!(await this.prisma.renewalCase.findUnique({ where: { id }, select: { id: true } }))) {
      throw new NotFoundException('Renewal Case not found.');
    }
    throw new ConflictException('Waiting for Customer is set only by recorded SMTP acceptance of an eligible case-linked message.');
  }

  async markAccepted(id: string, context: MutationContext, review?: { messageId?: string; expectedRevision?: number }) {
    const row = await this.prisma.renewalCase.findUnique({ where: { id }, include: { subscription: true } });
    if (!row) throw new NotFoundException('Renewal case not found.');
    const proposal = proposedRenewalPeriod(row.dueDate, row.subscription.renewalIntervalMonths);
    return this.transitionStatus(
      id,
      RenewalCaseStatus.ACCEPTED,
      { customerDecision: CustomerDecision.ACCEPTED, acceptedAt: this.clock.now(), clarificationPending: false,
        communicationRevision: { increment: 1 }, ...proposal },
      'renewal.case.marked_accepted',
      context,
      review,
    );
  }

  async markDoNotRenew(id: string, context: MutationContext, review?: { messageId?: string; expectedRevision?: number }) {
    return this.transitionStatus(
      id,
      RenewalCaseStatus.DO_NOT_RENEW,
      { customerDecision: CustomerDecision.REJECTED, doNotRenewAt: this.clock.now(), clarificationPending: false,
        communicationRevision: { increment: 1 } },
      'renewal.case.marked_do_not_renew',
      context,
      review,
    );
  }

  async markNeedsClarification(id: string, context: MutationContext) {
    return this.transitionStatus(id, RenewalCaseStatus.HUMAN_REVIEW,
      { customerDecision: CustomerDecision.UNDECIDED }, 'renewal.case.needs_clarification', context);
  }

  async markFulfilled(id: string, context: MutationContext) {
    const existing = await this.prisma.renewalCase.findUnique({ where: { id }, select: { subscriptionId: true, subscription: { select: { customerId: true } } } });
    if (!existing) throw new NotFoundException('Renewal case not found.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${existing.subscription.customerId} FOR UPDATE`;
      const { renewal: current, period } = await lockAcceptedRenewal(tx, id, existing.subscriptionId);
      if (current.subscription.customerId !== existing.subscription.customerId)
        throw new ConflictException('The renewal customer changed. Reload before fulfillment.');
      // The invoice may be independently deleted or corrected. Hold its row
      // until the tracking-only fulfillment commits; no payment gate is added.
      const invoices = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM invoices WHERE renewal_official_key = ${id} FOR UPDATE`;
      if (!invoices.length) throw new ConflictException('Record a verified official invoice linked to this renewal before fulfillment.');
      const invoice = await tx.invoice.findUnique({ where: { renewalOfficialKey: id } });
      if (!invoice || !isVerifiedOfficialInvoice(invoice) ||
          invoice.sourceRenewalCaseId !== id ||
          invoice.sourceSubscriptionId !== current.subscriptionId ||
          invoice.customerId !== current.subscription.customerId ||
          invoice.billingEntityId !== current.subscription.customer.billingEntityId ||
          invoice.periodStart.getTime() !== period.start.getTime() ||
          invoice.periodEnd.getTime() !== period.end.getTime()) {
        throw new ConflictException('Record a verified official invoice linked to this renewal before fulfillment.');
      }
      const changed = await tx.subscription.updateMany({
        where: { id: current.subscriptionId, renewalDate: current.dueDate },
        data: { renewalDate: period.next, currentTermEndDate: period.end },
      });
      if (changed.count !== 1) throw new ConflictException('Subscription tracking date changed; review before fulfillment.');
      const { subscription: _subscription, ...caseRow } = current;
      void _subscription; // Preserve the flat RenewalCase payload for the shared CAS primitive.
      const result = await applyRenewalCaseTransition(tx, this.audit, {
        id, currentRow: caseRow, toStatus: RenewalCaseStatus.FULFILLED,
        extraData: { fulfilledAt: this.clock.now(), clarificationPending: false,
          communicationRevision: { increment: 1 } }, eventKey: 'renewal.case.marked_fulfilled',
        actor: { actorType: ActorType.USER, actorId: context.actorId, ipAddress: context.ipAddress },
        auditMetadata: { invoiceId: invoice.id, oldRenewalDate: current.dueDate, newRenewalDate: period.next, trackingOnly: true },
      });
      if (result.kind === 'cas_lost') throw new ConflictException('Renewal changed concurrently.');
      return result.renewalCase;
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async transitionStatus(
    id: string,
    status: RenewalCaseStatus,
    extraData: Record<string, unknown>,
    eventKey: string,
    context: MutationContext,
    review?: { messageId?: string; expectedRevision?: number },
  ) {
    // Fast pre-check against a plain read: gives a precise, immediate rejection for a genuinely
    // illegal transition (wrong role of caller aside — e.g. ACCEPTED -> AWAITING_CUSTOMER) without
    // even opening a transaction. This is NOT what makes concurrent transitions safe — that is the
    // compare-and-swap write below, which re-checks the status atomically at the database level
    // using whatever the row's status actually is at write time, not this pre-check's snapshot.
    const current = await this.prisma.renewalCase.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Renewal Case not found.');
    if (status === RenewalCaseStatus.AWAITING_CUSTOMER &&
        (current.clarificationPending || current.status === RenewalCaseStatus.HUMAN_REVIEW))
      throw new ConflictException('A clarification must be accepted by SMTP before waiting for the customer.');
    if (TERMINAL_STATUSES.includes(current.status)) {
      throw new ConflictException(
        `Renewal Case is already ${current.status} and cannot be moved to ${status}.`,
      );
    }
    assertLegalRenewalCaseTransition(current.status, status);
    if (review?.expectedRevision !== undefined && review.expectedRevision !== current.communicationRevision)
      throw new ConflictException('Renewal changed since review. Refresh before recording the decision.');

    return this.prisma.$transaction(async (tx) => {
      if (review?.messageId && !(await tx.emailMessage.findFirst({
        where: { id: review.messageId, renewalCaseId: id, direction: 'INBOUND' }, select: { id: true },
      }))) throw new NotFoundException('Inbound reply not found for this renewal.');
      // Slice G §L — this shared primitive owns the actual CAS write, the re-fetch, and the audit
      // record; see its own doc comment (renewal-transition-policy.ts) for why it was extracted
      // (AiRoutingService's AI-actor auto-accept transition reuses the exact same function).
      const result = await applyRenewalCaseTransition(tx, this.audit, {
        id,
        currentRow: current,
        toStatus: status,
        extraData,
        eventKey,
        actor: { actorType: ActorType.USER, actorId: context.actorId, ipAddress: context.ipAddress },
        expectedCommunicationRevision: current.communicationRevision,
        auditMetadata: review?.messageId ? { replyMessageId: review.messageId } : { decisionSource: 'HUMAN_RECORDED' },
      });
      if (result.kind === 'cas_lost') {
        throw new ConflictException(
          `Renewal Case status changed concurrently (now ${result.currentStatus}); the requested transition to ${status} was not applied. Reload and try again.`,
        );
      }
      if (review?.messageId) {
        const read = await tx.emailMessage.updateMany({
          where: { id: review.messageId, renewalCaseId: id, direction: 'INBOUND', reviewedAt: null },
          data: { reviewedAt: this.clock.now(), reviewedBy: context.actorId },
        });
        if (read.count) await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.reply.reviewed',
          subjectType: 'EmailMessage', subjectId: review.messageId, metadata: { renewalCaseId: id, decision: status },
        }, tx);
      }
      return result.renewalCase;
    });
  }
}
