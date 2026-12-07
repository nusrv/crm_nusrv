import { isDeletedOutboxRequest } from '../mail/local-outbox-deletion';
import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  ActorType,
  CommunicationOutboxStatus,
  CustomerStatus,
  ReminderAudience,
  RenewalCaseStatus,
  RenewalDecisionOutcome,
  SubscriptionStatus,
} from '../../generated/prisma/enums';
import { customerDisplayName } from '../customers/customer-name.util';
import { CustomerEmailResolutionService } from '../customers/customer-email-resolution.service';
import { BusinessTimeService } from '../../time/business-time.service';
import { ClockService } from '../../time/clock.service';
import { aggregateEffectiveHolds, cycleStartDate, isReminderEligible } from './renewal-policy';
import { RenewalTemplateRenderer, type RenewalTemplateValues } from './renewal-template.renderer';

const subscriptionInclude = {
  customer: { include: { billingEntity: true } },
  serviceType: true,
} as const;

type EvaluatedSubscription = Prisma.SubscriptionGetPayload<{ include: typeof subscriptionInclude }>;
type SubscriptionForCaseEnsure = Pick<
  EvaluatedSubscription,
  'id' | 'customerId' | 'startDate' | 'renewalDate' | 'billingFrequency' | 'renewalIntervalMonths'
>;

const OVERDUE_ENROLLMENT_BATCH_SIZE = 500;
const RECONCILE_LIMIT = 500;

export interface RenewalEvaluationOptions {
  asOf?: Date;
  trigger?: 'scheduled' | 'manual' | 'test';
  actorId?: string;
  ipAddress?: string;
}

export interface RenewalEvaluationSummary {
  subscriptionsEvaluated: number;
  casesCreated: number;
  customerRemindersQueued: number;
  internalNotificationsQueued: number;
  duplicatesPrevented: number;
  heldDecisions: number;
  ineligibleDecisions: number;
  internalRulesWithoutRecipients: number;
  customerRemindersSkippedNoRecipient: number;
  overdueSubscriptionsScanned: number;
  overdueRenewalCasesCreated: number;
  asOf: string;
  businessDate: string;
}

/**
 * Slice B §2 — "latest suitable missed reminder only." Given today's actual daysBeforeDue and the
 * configured customer reminder milestones, returns the single applicable milestone: the smallest
 * configured milestone that is still >= daysBeforeDue (i.e. the most recent threshold the
 * countdown has crossed but not yet fired for). When the engine runs exactly on schedule this is
 * simply the exact-match milestone, unchanged from before. When a run was missed, this is what
 * makes the selection "catch up" to the nearest missed milestone without ever falling back
 * further than that — an older, still-older milestone is never selected once a newer one is
 * applicable, and the existing idempotency key (built from this milestone's own daysBeforeDue,
 * not the actual elapsed days) is what prevents ever re-queueing it once satisfied. Returns null
 * for an overdue subscription (daysBeforeDue < 0): once overdue, no stale automatic customer
 * reminder is ever queued — overdue visibility is the RenewalCase/overdue workflow's job, not a
 * new outbound email invented here.
 */
export function resolveApplicableCustomerMilestone<T extends { daysBeforeDue: number }>(
  rules: T[],
  daysBeforeDue: number,
): T | null {
  if (daysBeforeDue < 0) return null;
  return rules
    .filter((rule) => rule.daysBeforeDue >= daysBeforeDue)
    .reduce<T | null>(
      (closest, rule) => (!closest || rule.daysBeforeDue < closest.daysBeforeDue ? rule : closest),
      null,
    );
}

@Injectable()
export class RenewalEngineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly businessTime: BusinessTimeService,
    private readonly clock: ClockService,
    private readonly renderer: RenewalTemplateRenderer,
    private readonly emailResolution: CustomerEmailResolutionService,
  ) {}

  /** Bounded case-only reconciliation. Never invokes mail evaluation. */
  async reconcileCases(options: RenewalEvaluationOptions = {}) {
    const asOf = options.asOf ?? this.clock.now();
    const [reminderRules, notificationRules] = await Promise.all([
      this.prisma.reminderRule.findMany({ where: { enabled: true, template: { enabled: true } }, select: { daysBeforeDue: true } }),
      this.prisma.notificationRule.findMany({ where: { enabled: true }, select: { daysBeforeDue: true } }),
    ]);
    const configuredDays = [...reminderRules, ...notificationRules].map((rule) => rule.daysBeforeDue).filter((days) => days >= 0);
    const horizon = this.businessTime.addBusinessDays(asOf, configuredDays.length ? Math.max(...configuredDays) : 30);
    const candidates = await this.prisma.$queryRaw<Array<{ id: string; customerId: string }>>`
      SELECT s.id, s.customer_id AS customerId FROM subscriptions s
      JOIN customers c ON c.id = s.customer_id
      WHERE s.status = 'ACTIVE' AND c.status = 'ACTIVE' AND s.renewal_date <= ${horizon}
      AND NOT EXISTS (
        SELECT 1 FROM renewal_cases r WHERE r.subscription_id = s.id AND r.due_date = s.renewal_date
      )
      AND NOT EXISTS (
        SELECT 1 FROM audit_events a
        WHERE a.subject_type = 'RenewalCycle'
          AND a.subject_id = CONCAT(s.id, ':', DATE_FORMAT(s.renewal_date, '%Y-%m-%d'))
          AND a.event_key = 'renewal.case.deleted'
      )
      ORDER BY s.renewal_date ASC, s.id ASC LIMIT ${RECONCILE_LIMIT + 1}`;
    let casesCreated = 0;
    for (const candidate of candidates.slice(0, RECONCILE_LIMIT)) {
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const parent = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM customers WHERE id = ${candidate.customerId} AND status = 'ACTIVE' FOR UPDATE`;
          if (!parent.length) return false;
          const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT s.id FROM subscriptions s JOIN customers c ON c.id = s.customer_id LEFT JOIN audit_events a ON a.subject_type = 'RenewalCycle'
            AND a.subject_id = CONCAT(s.id, ':', DATE_FORMAT(s.renewal_date, '%Y-%m-%d'))
            AND a.event_key = 'renewal.case.deleted' WHERE s.id = ${candidate.id} AND s.customer_id = ${candidate.customerId} AND s.status = 'ACTIVE' AND c.status = 'ACTIVE' AND s.renewal_date <= ${horizon} AND a.id IS NULL FOR UPDATE`;
          if (!locked.length) return false;
          const subscription = await tx.subscription.findFirst({
            where: { id: candidate.id, status: SubscriptionStatus.ACTIVE, customer: { status: CustomerStatus.ACTIVE }, renewalDate: { lte: horizon } },
            select: { id: true, customerId: true, startDate: true, renewalDate: true, billingFrequency: true, renewalIntervalMonths: true },
          });
          if (!subscription) return false;
          const existing = await tx.renewalCase.findUnique({
            where: { subscriptionId_dueDate: { subscriptionId: subscription.id, dueDate: subscription.renewalDate } },
            select: { id: true },
          });
          if (existing) return false;
          await this.createCase(tx, subscription, options, asOf);
          return true;
        }, { isolationLevel: 'ReadCommitted' });
        if (created) casesCreated += 1;
      } catch (error) {
        if (!this.isUniqueViolation(error)) throw error;
      }
    }
    const result = { casesCreated, limitReached: candidates.length > RECONCILE_LIMIT };
    if (options.trigger === 'manual' || casesCreated > 0) {
      await this.audit.record({ actorType: options.actorId ? ActorType.USER : ActorType.SYSTEM,
        actorId: options.actorId, eventKey: 'renewal.reconciliation.completed', subjectType: 'RenewalEngine',
        subjectId: this.businessTime.businessDateKey(asOf), metadata: result, ipAddress: options.ipAddress });
    }
    return result;
  }

  async evaluateAll(options: RenewalEvaluationOptions = {}): Promise<RenewalEvaluationSummary> {
    const asOf = options.asOf ?? this.clock.now();
    const [reminderRules, notificationRules] = await Promise.all([
      this.prisma.reminderRule.findMany({
        where: { enabled: true, template: { enabled: true } },
        include: { template: true },
      }),
      this.prisma.notificationRule.findMany({ where: { enabled: true } }),
    ]);
    const configuredDays = [
      ...reminderRules.map((rule) => rule.daysBeforeDue),
      ...notificationRules.map((rule) => rule.daysBeforeDue),
    ].filter((days) => days >= 0);
    const maxDays = configuredDays.length ? Math.max(...configuredDays) : 30;
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        status: SubscriptionStatus.ACTIVE,
        customer: { status: CustomerStatus.ACTIVE },
        renewalDate: {
          gte: this.businessTime.businessDate(asOf),
          lte: this.businessTime.addBusinessDays(asOf, maxDays),
        },
      },
      include: subscriptionInclude,
      orderBy: [{ renewalDate: 'asc' }, { id: 'asc' }],
    });
    const summary: RenewalEvaluationSummary = {
      subscriptionsEvaluated: subscriptions.length,
      casesCreated: 0,
      customerRemindersQueued: 0,
      internalNotificationsQueued: 0,
      duplicatesPrevented: 0,
      heldDecisions: 0,
      ineligibleDecisions: 0,
      internalRulesWithoutRecipients: 0,
      customerRemindersSkippedNoRecipient: 0,
      overdueSubscriptionsScanned: 0,
      overdueRenewalCasesCreated: 0,
      asOf: asOf.toISOString(),
      businessDate: this.businessTime.businessDateKey(asOf),
    };

    const overdueEnrollment = await this.enrollOverdueSubscriptions(options, asOf);
    summary.overdueSubscriptionsScanned = overdueEnrollment.scanned;
    summary.overdueRenewalCasesCreated = overdueEnrollment.casesCreated;

    for (const subscription of subscriptions) {
      const ensured = await this.ensureCase(subscription, options, asOf);
      if (!ensured) continue; // Changed/inactive subscription; the next reconciliation uses the current cycle.
      if (ensured.created) summary.casesCreated += 1;
      const renewalCase = await this.prisma.renewalCase.findUniqueOrThrow({
        where: { id: ensured.id },
        include: { holds: { where: { active: true }, orderBy: { createdAt: 'desc' } } },
      }).catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return null;
        throw error;
      });
      if (!renewalCase) continue; // Deleted after case enrollment.
      const daysBeforeDue = this.businessTime.daysUntil(subscription.renewalDate, asOf);
      const customerRule = resolveApplicableCustomerMilestone(reminderRules, daysBeforeDue);
      const internalRules = notificationRules.filter(
        (rule) => rule.daysBeforeDue === daysBeforeDue,
      );
      if (!customerRule && !internalRules.length) {
        await this.prisma.renewalCase.updateMany({
          where: { id: renewalCase.id },
          data: { lastEvaluatedAt: asOf },
        });
        continue;
      }
      if (!isReminderEligible(renewalCase.status)) {
        if (
          await this.recordDecision(
            renewalCase.id,
            `ineligible:${daysBeforeDue}:${renewalCase.status}`,
            RenewalDecisionOutcome.SKIPPED_INELIGIBLE,
            daysBeforeDue,
            `Workflow status ${renewalCase.status} does not permit renewal reminders.`,
            options,
          )
        ) {
          summary.ineligibleDecisions += 1;
        }
        continue;
      }

      const holdPolicy = aggregateEffectiveHolds(renewalCase.holds, asOf);
      const values = this.templateValues(subscription, renewalCase.id);
      if (customerRule?.template && customerReminderAutomationEnabled()) {
        if (holdPolicy.stopCustomerReminders) {
          if (
            await this.recordDecision(
              renewalCase.id,
              `hold:customer:${holdPolicy.customerReminderHoldIds.join(',')}:${customerRule.id}`,
              RenewalDecisionOutcome.SKIPPED_HOLD,
              daysBeforeDue,
              'Customer reminder suppressed by an active workflow hold.',
              options,
              { effectiveHoldIds: holdPolicy.customerReminderHoldIds },
            )
          ) {
            summary.heldDecisions += 1;
          }
        } else {
          // Authoritative recipient resolution (see CustomerEmailResolutionService): never read
          // subscription.customer.primaryEmail directly — that scalar can be stale relative to the
          // normalized email channels, and must never be trusted once normalized data exists and
          // says there is no currently active primary.
          const resolvedRecipient = await this.emailResolution.resolvePrimaryRecipient(
            subscription.customerId,
          );
          if (!resolvedRecipient) {
            await this.audit.record({
              actorType: options.actorId ? ActorType.USER : ActorType.SYSTEM,
              actorId: options.actorId,
              eventKey: 'renewal.reminder.skipped.no_recipient',
              subjectType: 'RenewalCase',
              subjectId: renewalCase.id,
              metadata: {
                subscriptionId: subscription.id,
                customerId: subscription.customerId,
                daysBeforeDue,
                reminderRuleId: customerRule.id,
              },
              ipAddress: options.ipAddress,
            });
            summary.customerRemindersSkippedNoRecipient += 1;
          } else {
            const queued = await this.queueOutbox({
              subscription,
              renewalCaseId: renewalCase.id,
              audience: ReminderAudience.CUSTOMER,
              recipient: resolvedRecipient.email,
              subject: this.renderer.render(customerRule.template.subjectTemplate, values),
              body: this.renderer.render(customerRule.template.bodyTemplate, values),
              // Stored/idempotency-keyed on the milestone's own daysBeforeDue, not the actual
              // elapsed days computed above — this is what makes a missed-and-caught-up milestone
              // dedupe correctly across the different actual day counts it might be evaluated on
              // (see resolveApplicableCustomerMilestone).
              daysBeforeDue: customerRule.daysBeforeDue,
              reminderRuleId: customerRule.id,
              idempotencyParts: [
                'customer',
                renewalCase.id,
                customerRule.id,
                String(customerRule.daysBeforeDue),
              ],
              asOf,
              options,
            });
            if (queued) summary.customerRemindersQueued += 1;
            else summary.duplicatesPrevented += 1;
          }
        }
      }

      for (const rule of internalRules) {
        if (holdPolicy.stopInternalNotifications && rule.suppressOnWorkflowHold) {
          if (
            await this.recordDecision(
              renewalCase.id,
              `hold:internal:${holdPolicy.internalNotificationHoldIds.join(',')}:${rule.id}`,
              RenewalDecisionOutcome.SKIPPED_HOLD,
              daysBeforeDue,
              'Internal escalation suppressed by an active workflow hold.',
              options,
              { effectiveHoldIds: holdPolicy.internalNotificationHoldIds },
            )
          ) {
            summary.heldDecisions += 1;
          }
          continue;
        }
        const recipients = await this.internalRecipients(rule.recipientRoles, rule.recipientEmails);
        if (!recipients.length) {
          summary.internalRulesWithoutRecipients += 1;
          continue;
        }
        for (const recipient of recipients) {
          const queued = await this.queueOutbox({
            subscription,
            renewalCaseId: renewalCase.id,
            audience: ReminderAudience.INTERNAL,
            recipient,
            subject: this.renderer.render(rule.subjectTemplate, values),
            body: this.renderer.render(rule.bodyTemplate, values),
            daysBeforeDue,
            notificationRuleId: rule.id,
            idempotencyParts: [
              'internal',
              renewalCase.id,
              rule.id,
              recipient.toLowerCase(),
              String(daysBeforeDue),
            ],
            asOf,
            options,
          });
          if (queued) summary.internalNotificationsQueued += 1;
          else summary.duplicatesPrevented += 1;
        }
      }
      await this.prisma.renewalCase.updateMany({
        where: { id: renewalCase.id },
        data: { lastEvaluatedAt: asOf },
      });
    }

    await this.audit.record({
      actorType: options.actorId ? ActorType.USER : ActorType.SYSTEM,
      actorId: options.actorId,
      eventKey:
        options.trigger === 'manual'
          ? 'renewal.engine.manual_execution.completed'
          : 'renewal.engine.scheduled_execution.completed',
      subjectType: 'RenewalEngine',
      subjectId: summary.businessDate,
      metadata: summary,
      ipAddress: options.ipAddress,
    });
    return summary;
  }

  /**
   * Slice B §3 — ACTIVE-customer, ACTIVE-subscription overdue enrollment: ensures a RenewalCase
   * exists for every overdue subscription, without ever evaluating or queueing a customer
   * reminder for it (that stays this method's caller's job, and only ever runs for the
   * upcoming/on-schedule window above). Paginated by cursor rather than one unbounded query — the
   * production overdue backlog size is unknown and unbounded a priori, so this must not assume a
   * single findMany() is safe. ensureCase() itself is already idempotent (unique-violation ->
   * lookup-existing), so no additional "does a case already exist" filter is needed in the query
   * itself; an already-cased subscription is simply a cheap no-op through the same call.
   */
  private async enrollOverdueSubscriptions(
    options: RenewalEvaluationOptions,
    asOf: Date,
  ): Promise<{ scanned: number; casesCreated: number }> {
    const cutoff = this.businessTime.businessDate(asOf);
    let scanned = 0;
    let casesCreated = 0;
    let cursor: string | undefined;

    for (;;) {
      const batch = await this.prisma.subscription.findMany({
        where: {
          status: SubscriptionStatus.ACTIVE,
          customer: { status: CustomerStatus.ACTIVE },
          renewalDate: { lt: cutoff },
        },
        select: {
          id: true,
          customerId: true,
          startDate: true,
          renewalDate: true,
          billingFrequency: true,
          renewalIntervalMonths: true,
        },
        orderBy: { id: 'asc' },
        take: OVERDUE_ENROLLMENT_BATCH_SIZE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (!batch.length) break;

      for (const subscription of batch) {
        scanned += 1;
        const ensured = await this.ensureCase(subscription, options, asOf);
        if (ensured?.created) casesCreated += 1;
      }

      cursor = batch[batch.length - 1]!.id;
      if (batch.length < OVERDUE_ENROLLMENT_BATCH_SIZE) break;
    }

    return { scanned, casesCreated };
  }

  private async createCase(
    tx: Prisma.TransactionClient, subscription: SubscriptionForCaseEnsure,
    options: RenewalEvaluationOptions, asOf: Date,
  ) {
    const renewalCase = await tx.renewalCase.create({
      data: {
        subscriptionId: subscription.id,
        cycleStartDate: cycleStartDate(
          subscription.startDate,
          subscription.renewalDate,
          subscription.billingFrequency,
          subscription.renewalIntervalMonths,
        ),
        dueDate: subscription.renewalDate,
        lastEvaluatedAt: asOf,
      },
    });
    await this.audit.record(
      {
        actorType: options.actorId ? ActorType.USER : ActorType.SYSTEM,
        actorId: options.actorId,
        eventKey: 'renewal.case.created',
        subjectType: 'RenewalCase',
        subjectId: renewalCase.id,
        newState: renewalCase,
        metadata: { subscriptionId: subscription.id, trigger: options.trigger ?? 'scheduled' },
        ipAddress: options.ipAddress,
      },
      tx,
    );
    return renewalCase;
  }

  private async ensureCase(
    subscription: SubscriptionForCaseEnsure,
    options: RenewalEvaluationOptions,
    asOf: Date,
  ): Promise<{ id: string; created: boolean } | null> {
    try {
      return await this.prisma.$transaction(async tx => {
        // Customer-first order matches delete/edit/dispatch and manual reconciliation.
        const parent = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM customers WHERE id = ${subscription.customerId} AND status = 'ACTIVE' FOR UPDATE`;
        if (!parent.length) return null;
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT s.id FROM subscriptions s JOIN customers c ON c.id = s.customer_id
          LEFT JOIN audit_events a ON a.subject_type = 'RenewalCycle'
            AND a.subject_id = CONCAT(s.id, ':', DATE_FORMAT(s.renewal_date, '%Y-%m-%d'))
            AND a.event_key = 'renewal.case.deleted'
          WHERE s.id = ${subscription.id} AND s.customer_id = ${subscription.customerId} AND s.status = 'ACTIVE' AND c.status = 'ACTIVE' AND a.id IS NULL
          AND s.renewal_date = ${subscription.renewalDate} AND s.start_date = ${subscription.startDate}
          AND s.billing_frequency = ${subscription.billingFrequency}
          AND s.renewal_interval_months <=> ${subscription.renewalIntervalMonths}
          FOR UPDATE`;
        if (!locked.length) return null;
        const record = await this.createCase(tx, subscription, options, asOf);
        return { id: record.id, created: true };
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if (!this.isUniqueViolation(error)) throw error;
      const existing = await this.prisma.renewalCase.findUniqueOrThrow({
        where: {
          subscriptionId_dueDate: {
            subscriptionId: subscription.id,
            dueDate: subscription.renewalDate,
          },
        },
        select: { id: true },
      }).catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return null;
        throw error;
      });
      return existing ? { id: existing.id, created: false } : null;
    }
  }

  private async queueOutbox(input: {
    subscription: EvaluatedSubscription;
    renewalCaseId: string;
    audience: ReminderAudience;
    recipient: string;
    subject: string;
    body: string;
    daysBeforeDue: number;
    reminderRuleId?: string;
    notificationRuleId?: string;
    idempotencyParts: string[];
    asOf: Date;
    options: RenewalEvaluationOptions;
  }): Promise<boolean> {
    const idempotencyKey = this.idempotencyKey(input.idempotencyParts);
    const outboxId = randomUUID();
    try {
      const queued = await this.prisma.$transaction(async (tx) => {
        const present = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM renewal_cases WHERE id = ${input.renewalCaseId} FOR UPDATE`;
        if (!present.length) return false;
        if (await isDeletedOutboxRequest(tx, 'CommunicationOutbox', idempotencyKey)) return false;
        // A rule may have been deleted after the evaluator loaded its configuration.
        if (input.reminderRuleId && !(await tx.$queryRaw<Array<{ id: string }>>`SELECT r.id FROM reminder_rules r JOIN renewal_templates t ON t.id = r.template_id WHERE r.id = ${input.reminderRuleId} AND r.enabled = TRUE AND t.enabled = TRUE FOR UPDATE`).length) return false;
        if (input.notificationRuleId && !(await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM notification_rules WHERE id = ${input.notificationRuleId} AND enabled = TRUE FOR UPDATE`).length) return false;
        await this.audit.record(
          {
            actorType: input.options.actorId ? ActorType.USER : ActorType.SYSTEM,
            actorId: input.options.actorId,
            eventKey: 'renewal.reminder.evaluated',
            subjectType: 'RenewalCase',
            subjectId: input.renewalCaseId,
            metadata: {
              audience: input.audience,
              daysBeforeDue: input.daysBeforeDue,
              idempotencyKey,
            },
            ipAddress: input.options.ipAddress,
          },
          tx,
        );
        const queuedAudit = await this.audit.record(
          {
            actorType: input.options.actorId ? ActorType.USER : ActorType.SYSTEM,
            actorId: input.options.actorId,
            eventKey:
              input.audience === ReminderAudience.CUSTOMER
                ? 'renewal.reminder.queued'
                : 'renewal.internal_escalation.queued',
            subjectType: 'CommunicationOutbox',
            subjectId: outboxId,
            metadata: {
              renewalCaseId: input.renewalCaseId,
              subscriptionId: input.subscription.id,
              recipient: input.recipient,
              daysBeforeDue: input.daysBeforeDue,
              idempotencyKey,
            },
            ipAddress: input.options.ipAddress,
          },
          tx,
        );
        await tx.communicationOutbox.create({
          data: {
            id: outboxId,
            customerId: input.subscription.customerId,
            subscriptionId: input.subscription.id,
            renewalCaseId: input.renewalCaseId,
            reminderRuleId: input.reminderRuleId,
            notificationRuleId: input.notificationRuleId,
            auditEventId: queuedAudit.id,
            audience: input.audience,
            recipient: input.recipient.trim().toLowerCase(),
            subject: input.subject,
            body: input.body,
            daysBeforeDue: input.daysBeforeDue,
            status: CommunicationOutboxStatus.QUEUED,
            scheduledAt: input.asOf,
            idempotencyKey,
          },
        });
        if (input.audience === ReminderAudience.CUSTOMER) {
          await tx.renewalCase.updateMany({
            where: { id: input.renewalCaseId, status: RenewalCaseStatus.UPCOMING },
            data: { status: RenewalCaseStatus.REMINDER_CYCLE },
          });
        }
        return true;
      });
      return queued;
    } catch (error) {
      if (!this.isUniqueViolation(error)) throw error;
      await this.recordDecision(
        input.renewalCaseId,
        `duplicate:${idempotencyKey}`,
        RenewalDecisionOutcome.DUPLICATE_PREVENTED,
        input.daysBeforeDue,
        'A communication with the same idempotency key already exists.',
        input.options,
      );
      return false;
    }
  }

  private async recordDecision(
    renewalCaseId: string,
    decisionSeed: string,
    outcome: RenewalDecisionOutcome,
    daysBeforeDue: number,
    reason: string,
    options: RenewalEvaluationOptions,
    metadata?: Record<string, unknown>,
  ): Promise<boolean> {
    const decisionKey = this.idempotencyKey([renewalCaseId, decisionSeed]);
    try {
      const recorded = await this.prisma.$transaction(async (tx) => {
        const present = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM renewal_cases WHERE id = ${renewalCaseId} FOR UPDATE`;
        if (!present.length) return false;
        const decision = await tx.renewalEvaluationDecision.create({
          data: { renewalCaseId, decisionKey, outcome, daysBeforeDue, reason },
        });
        await this.audit.record(
          {
            actorType: options.actorId ? ActorType.USER : ActorType.SYSTEM,
            actorId: options.actorId,
            eventKey:
              outcome === RenewalDecisionOutcome.SKIPPED_HOLD
                ? 'renewal.reminder.skipped.hold'
                : outcome === RenewalDecisionOutcome.SKIPPED_INELIGIBLE
                  ? 'renewal.reminder.skipped.ineligible'
                  : 'renewal.reminder.duplicate_prevented',
            subjectType: 'RenewalEvaluationDecision',
            subjectId: decision.id,
            metadata: { renewalCaseId, daysBeforeDue, reason, decisionKey, ...metadata },
            ipAddress: options.ipAddress,
          },
          tx,
        );
        return true;
      });
      return recorded;
    } catch (error) {
      if (this.isUniqueViolation(error)) return false;
      throw error;
    }
  }

  private templateValues(
    subscription: EvaluatedSubscription,
    renewalCaseId: string,
  ): RenewalTemplateValues {
    return {
      customerCompany: customerDisplayName(subscription.customer),
      customerContact: subscription.customer.contactName ?? customerDisplayName(subscription.customer),
      subscriptionName: subscription.name,
      serviceType: subscription.serviceType?.name ?? subscription.serviceTypeNameSnapshot ?? subscription.name,
      renewalDate: this.businessTime.databaseDateKey(subscription.renewalDate),
      serviceDescription: subscription.description ?? subscription.name,
      renewalAmount: subscription.sellingPrice.toFixed(3),
      currency: subscription.currency,
      billingEntity: subscription.customer.billingEntity?.name ?? subscription.customer.billingEntityNameSnapshot ?? 'Unassigned issuer',
      renewalCaseReference: renewalCaseId,
    };
  }

  private async internalRecipients(roleValue: unknown, emailValue: unknown): Promise<string[]> {
    const roles = this.stringArray(roleValue);
    const configuredEmails = this.stringArray(emailValue);
    const users = roles.length
      ? await this.prisma.user.findMany({
          where: {
            active: true,
            roles: { some: { role: { code: { in: roles } } } },
          },
          select: { email: true },
        })
      : [];
    return [
      ...new Set(
        [...configuredEmails, ...users.map((user) => user.email)]
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
  }

  private stringArray(value: unknown): string[] {
    return Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === 'string')
      : [];
  }

  private idempotencyKey(parts: string[]): string {
    return `renewal:${createHash('sha256').update(parts.join('|')).digest('hex')}`;
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}

// Detection/internal evaluation remain active; customer delivery requires human approval.
function customerReminderAutomationEnabled(): boolean { return false; }
