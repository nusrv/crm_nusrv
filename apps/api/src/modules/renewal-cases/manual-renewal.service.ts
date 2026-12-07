import { deleteLockedOutboxRows, isDeletedOutboxRequest, type LockedOutboxRow } from '../mail/local-outbox-deletion';
import { summarizeSmtpEvidence } from '../mail/smtp-evidence-summary';
import { outboundMailboxEvidence } from '../mail/outbound-mailbox-evidence';
import { randomUUID, createHash } from 'node:crypto';
import { requireCurrentOperator } from '../../identity/current-operator';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../database/prisma.service';
import type { CommunicationOutbox, Prisma, RenewalCase } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';
import { CustomerEmailResolutionService } from '../customers/customer-email-resolution.service';
import { hasRecordedSmtpAcceptance, resendAuthorizationSchema } from '../mail/outbound-resend-policy';
import { renewalRecipients, renewalRecipientName, type RenewalRecipient } from './renewal-mail-recipient';
import { isReminderEligible } from './renewal-policy';
import { customerPackageDetails, customerServiceIdentifiers } from './reminder-package-details';
import { reminderCcSchema, canonicalCcAddresses, storedCcAddresses, ccAddressesRegistered } from './reminder-cc';

const caseInclude = { subscription: { include: { customer: true, serviceType: { select: { name: true } }, servicePackage: { select: { name: true } }, identifiers: { where: { active: true } } } } } as const;
const reviewable = ['UPCOMING', 'REMINDER_CYCLE', 'AWAITING_CUSTOMER', 'HUMAN_REVIEW'] as const;
type Purpose = 'REMINDER' | 'CLARIFICATION';
const sendSchema = z.object({
  recipient: z.email().max(320),
  recipientContactId: z.uuid().nullable().optional(),
  ccAddresses: reminderCcSchema.default([]),
  purpose: z.enum(['REMINDER', 'CLARIFICATION']).default('REMINDER'),
  subject: z.string().trim().min(1).max(500).regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(60000),
  idempotencyKey: z.uuid(),
  expectedRevision: z.number().int().nonnegative(),
}).strict();

export function readableRenewalReference(id: string, dueDate: Date) {
  return `RNW-${dueDate.getUTCFullYear()}-${createHash('sha256').update(id).digest('hex').slice(0, 10).toUpperCase()}`;
}

function requireCurrentCycle(row: { dueDate: Date; subscription: { renewalDate: Date } }) {
  if (row.dueDate.getTime() !== row.subscription.renewalDate.getTime()) {
    throw new ConflictException('This is a historical renewal cycle. Review the current subscription date before preparing a new message.');
  }
}

function requireSendEligibility(row: RenewalCase, purpose: Purpose) {
  const eligible = purpose === 'CLARIFICATION'
    ? row.status === 'HUMAN_REVIEW' && row.clarificationPending
    : isReminderEligible(row.status) && !row.clarificationPending;
  if (!eligible) throw new ConflictException('This case does not currently permit this message.');
}

@Injectable()
export class ManualRenewalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly emails: CustomerEmailResolutionService,
  ) {}

  async prepare(id: string) {
    const row = await this.prisma.renewalCase.findUnique({ where: { id }, include: caseInclude });
    if (!row) throw new NotFoundException('Renewal case not found.');
    const purpose = row.clarificationPending ? 'CLARIFICATION' : 'REMINDER';
    requireSendEligibility(row, purpose);
    requireCurrentCycle(row);
    const sub = row.subscription;
    if (sub.status !== 'ACTIVE' || sub.customer.status !== 'ACTIVE') {
      throw new ConflictException('The subscription and customer must be active to prepare a renewal message.');
    }
    const { options, defaultRecipient } = await renewalRecipients(this.prisma, this.emails, sub.customerId);
    const recipientName = renewalRecipientName(defaultRecipient);
    const reference = readableRenewalReference(id, row.dueDate);
    const identifiers = customerServiceIdentifiers(sub.identifiers);
    const packageName = sub.packageNameSnapshot?.trim() || sub.servicePackage?.name;
    const serviceName = sub.serviceType?.name ?? sub.serviceTypeNameSnapshot;
    const details = [
      `Subscription: ${sub.name}`,
      serviceName ? `Service: ${serviceName}` : null,
      packageName && packageName !== sub.name ? `Package: ${packageName}` : null,
      ...identifiers,
      ...customerPackageDetails(sub.packageSpecificationsSnapshot),
      sub.description?.trim() ? `Description: ${sub.description.trim()}` : null,
      `Renewal due: ${row.dueDate.toISOString().slice(0, 10)}`,
      `Renewal term: ${sub.renewalIntervalMonths == null ? 'Not configured' : `${sub.renewalIntervalMonths} months`}`,
      `Amount: ${sub.sellingPrice.toString()} ${sub.currency}`,
    ].filter((line): line is string => line !== null).join('\n');
    const subject = purpose === 'CLARIFICATION'
      ? `[${reference}] Renewal clarification — ${sub.name}`
      : `[${reference}] Renewal confirmation — ${sub.name}`;
    const body = purpose === 'CLARIFICATION'
      ? ''
      : `Dear ${recipientName},\n\nPlease confirm the renewal of the following subscription:\n\n${details}\n\nPlease reply to confirm renewal or let us know if you need clarification.\n\nReference: ${reference}`;
    return {
      communicationRevision: row.communicationRevision, purpose, options, recipient: defaultRecipient?.email ?? null, recipientContactId: defaultRecipient?.contactId ?? null,
      recipientName, reference, subject, body, customerId: sub.customerId,
      customer: sub.customer.nameEn || sub.customer.nameAr, service: sub.name, dueDate: row.dueDate,
      termMonths: sub.renewalIntervalMonths, amount: sub.sellingPrice.toString(), currency: sub.currency,
    };
  }

  async send(id: string, value: unknown, actorId: string) {
    const parsed = sendSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException('Valid recipient, subject, message and request identity are required.');
    const input = parsed.data;
    const ccAddresses = canonicalCcAddresses(input.ccAddresses, input.recipient);
    const key = `manual-renewal:${actorId}:${input.idempotencyKey}`;
    return this.prisma.$transaction(async (tx) => {
      await requireCurrentOperator(tx, actorId);
      const existing = await tx.communicationOutbox.findUnique({ where: { idempotencyKey: key } });
      if (existing) {
        if (existing.renewalCaseId !== id || existing.recipient !== input.recipient ||
            existing.body !== input.body || existing.subject !== input.subject ||
            JSON.stringify(storedCcAddresses(existing.ccAddressesJson, existing.recipient)) !== JSON.stringify(ccAddresses) ||
            (existing.purpose ?? 'REMINDER') !== input.purpose ||
            (input.recipientContactId !== undefined && existing.recipientContactId !== input.recipientContactId)) {
          throw new ConflictException('Request identity already used for a different message.');
        }
        return existing;
      }
      const row = await tx.renewalCase.findUnique({ where: { id }, include: caseInclude });
      if (!row) throw new NotFoundException('Renewal case not found.');
      requireSendEligibility(row, input.purpose);
      requireCurrentCycle(row);
      await this.lockCurrentCycle(tx, row);
      if (row.communicationRevision !== input.expectedRevision) throw new ConflictException('Renewal changed since the draft was prepared. Refresh and prepare a new message.');
      if (row.subscription.status !== 'ACTIVE' || row.subscription.customer.status !== 'ACTIVE') throw new ConflictException('The subscription and customer must be active to send a renewal message.');
      if (row.subscription.customer.billingEntityLiveId === null) throw new ConflictException('Assign an active issuer before sending a renewal message.');
      const reference = readableRenewalReference(id, row.dueDate);
      if (!input.subject.includes(`[${reference}]`)) throw new BadRequestException('Keep the renewal reference in the subject.');
      const recipient = await this.validateRecipient(tx, row.subscription.customerId, input.recipientContactId, input.recipient);
      await this.validateCc(tx, row.subscription.customerId, ccAddresses);
      const revision = await this.reserveCase(tx, row, input.purpose);
      return this.queue(tx, { caseId: id, subscriptionId: row.subscriptionId, customerId: row.subscription.customerId,
        recipient, ccAddresses, actorId, key, purpose: input.purpose, revision, subject: input.subject, body: input.body });
    }, { isolationLevel: 'ReadCommitted' });
  }

  async review(id: string, pending: boolean, actorId: string, input?: unknown) {
    const parsed = z.object({ messageId: z.uuid(), expectedRevision: z.number().int().nonnegative() }).strict().safeParse(input);
    if (!parsed.success) throw new BadRequestException('Select the inbound reply being reviewed.');
    const { messageId } = parsed.data;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM renewal_cases WHERE id = ${id} FOR UPDATE`;
      const row = await tx.renewalCase.findUnique({ where: { id } });
      if (!row || !reviewable.some(status => status === row.status)) throw new ConflictException('The current renewal state cannot enter review.');
      if (row.communicationRevision !== parsed.data.expectedRevision) throw new ConflictException('Renewal changed since review. Refresh before recording the decision.');
      const reply = await tx.emailMessage.findFirst({ where: { id: messageId, renewalCaseId: id, direction: 'INBOUND' }, select: { id: true } });
      if (!reply) throw new NotFoundException('Inbound message not found.');
      if (pending) {
        await tx.renewalCase.update({ where: { id }, data: { status: 'HUMAN_REVIEW', customerDecision: 'UNDECIDED', clarificationPending: true, communicationRevision: { increment: 1 } } });
      }
      const read = await tx.emailMessage.updateMany({ where: { id: messageId, renewalCaseId: id, direction: 'INBOUND', reviewedAt: null }, data: { reviewedAt: new Date(), reviewedBy: actorId } });
      if (read.count) await this.audit.record({ actorType: ActorType.USER, actorId, eventKey: 'renewal.reply.reviewed', subjectType: 'EmailMessage', subjectId: messageId, metadata: { renewalCaseId: id } }, tx);
      await this.audit.record({
        actorType: ActorType.USER, actorId, subjectType: 'RenewalCase', subjectId: id,
        eventKey: pending ? 'renewal.case.needs_clarification' : 'renewal.case.kept_in_review',
        metadata: { messageId, clarificationPending: pending ? true : row.clarificationPending },
      }, tx);
      return tx.renewalCase.findUniqueOrThrow({ where: { id } });
    });
  }

  async resend(id: string, outboxId: string, value: unknown, actorId: string) {
    const parsed = resendAuthorizationSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException('Acknowledge the risk of duplicate delivery before resending.');
    const key = `manual-renewal-resend:${actorId}:${parsed.data.idempotencyKey}`;
    return this.prisma.$transaction(async (tx) => {
      await requireCurrentOperator(tx, actorId);
      const existing = await tx.communicationOutbox.findUnique({ where: { idempotencyKey: key } });
      if (existing) {
        if (existing.renewalCaseId !== id || existing.resendOfId !== outboxId)
          throw new ConflictException('Request identity already used for a different message.');
        return existing;
      }
      const original = await tx.communicationOutbox.findFirst({ where: { id: outboxId, renewalCaseId: id } });
      if (!original || original.audience !== 'CUSTOMER' || !original.manualApprovedBy)
        throw new NotFoundException('Customer message not found.');
      if (original.status !== 'FAILED' || !original.smtpUncertain ||
          await hasRecordedSmtpAcceptance(tx, 'CommunicationOutbox', outboxId) ||
          await tx.communicationOutbox.findUnique({ where: { resendOfId: outboxId } }))
        throw new ConflictException('This message is not eligible for an authorized resend.');
      const row = await tx.renewalCase.findUnique({ where: { id }, include: caseInclude });
      if (!row) throw new NotFoundException('Renewal case not found.');
      if (row.subscription.status !== 'ACTIVE' || row.subscription.customer.status !== 'ACTIVE' ||
          original.subscriptionId !== row.subscriptionId || original.customerId !== row.subscription.customerId) {
        throw new ConflictException('The original message no longer matches an active customer and subscription for this case.');
      }
      if (row.subscription.customer.billingEntityLiveId === null) throw new ConflictException('Assign an active issuer before sending a renewal message.');
      const purpose = original.purpose === 'CLARIFICATION' ? 'CLARIFICATION' : 'REMINDER';
      requireSendEligibility(row, purpose);
      requireCurrentCycle(row);
      await this.lockCurrentCycle(tx, row);
      if ((purpose === 'CLARIFICATION' || original.caseRevision !== null) && row.communicationRevision !== original.caseRevision)
        throw new ConflictException('This message has been superseded. Prepare a new message after review.');
      await tx.$queryRaw`SELECT id FROM communication_outbox WHERE id = ${outboxId} FOR UPDATE`;
      const current = await tx.communicationOutbox.findFirst({ where: { id: outboxId, renewalCaseId: id } });
      if (!current || current.status !== 'FAILED' || !current.smtpUncertain ||
          current.recipient !== original.recipient || current.customerId !== original.customerId ||
          current.subscriptionId !== original.subscriptionId ||
          await hasRecordedSmtpAcceptance(tx, 'CommunicationOutbox', outboxId) ||
          await tx.communicationOutbox.findUnique({ where: { resendOfId: outboxId } }))
        throw new ConflictException('This message is not eligible for an authorized resend.');
      const recipient = await this.validateRecipient(tx, original.customerId, original.recipientContactId, original.recipient);
      const ccAddresses = storedCcAddresses(original.ccAddressesJson, original.recipient);
      if (!ccAddresses) throw new ConflictException('Stored CC addresses require review.');
      await this.validateCc(tx, original.customerId, ccAddresses);
      const revision = await this.reserveCase(tx, row, purpose);
      return this.queue(tx, {
        caseId: id, subscriptionId: row.subscriptionId, customerId: original.customerId,
        recipient, ccAddresses, actorId, key, purpose, revision, subject: original.subject, body: original.body, resendOfId: outboxId,
      });
    }, { isolationLevel: 'ReadCommitted' });
  }

  async removeOutbox(id: string, outboxId: string, actorId: string) {
    return this.prisma.$transaction(async tx => {
      const parent = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM renewal_cases WHERE id = ${id} FOR UPDATE`;
      if (!parent.length) throw new NotFoundException('Renewal case not found.');
      const rows = await tx.$queryRaw<LockedOutboxRow[]>`
        SELECT id, status, idempotency_key AS idempotencyKey, resend_of_id AS resendOfId,
          smtp_uncertain AS smtpUncertain, attempts, email_message_id AS emailMessageId
        FROM communication_outbox WHERE id = ${outboxId} AND renewal_case_id = ${id} FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Message not found.');
      await deleteLockedOutboxRows(tx, this.audit, 'CommunicationOutbox', rows, actorId);
      return { id: outboxId, deleted: true };
    });
  }

  async evidence(id: string, outboxId: string) {
    const row = await this.prisma.communicationOutbox.findFirst({
      where: { id: outboxId, renewalCaseId: id },
      select: { id: true, recipient: true, ccAddressesJson: true, attempts: true, smtpUncertain: true, resendOfId: true, status: true, lastError: true },
    });
    if (!row) throw new NotFoundException('Message not found.');
    const events = await this.prisma.auditEvent.findMany({
      where: { subjectId: outboxId, subjectType: 'CommunicationOutbox' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, eventKey: true, actorId: true, actorType: true, metadata: true, createdAt: true },
      take: 101,
    });
    const mailboxEvidence = await outboundMailboxEvidence(this.prisma, 'CommunicationOutbox', outboxId, events, events.length > 100);
    return { ...row, ccAddresses: storedCcAddresses(row.ccAddressesJson, row.recipient) ?? [], events: events.slice(0, 100), smtpEvidence: summarizeSmtpEvidence('CommunicationOutbox', events, events.length > 100), mailboxEvidence };
  }

  async replies(id: string) {
    return this.prisma.emailMessage.findMany({ where: { renewalCaseId: id, direction: 'INBOUND' }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: 100, select: { id: true, direction: true, subject: true, bodyText: true, fromAddress: true, occurredAt: true, reviewedAt: true } });
  }

  async markRead(id: string, messageId: string, actorId: string, read = true) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.emailMessage.updateMany({
        where: { id: messageId, renewalCaseId: id, direction: 'INBOUND', reviewedAt: read ? null : { not: null } },
        data: { reviewedAt: read ? new Date() : null, reviewedBy: read ? actorId : null },
      });
      if (result.count) {
        await this.audit.record({
          actorType: ActorType.USER, actorId, eventKey: read ? 'renewal.reply.reviewed' : 'renewal.reply.marked_unread',
          subjectType: 'EmailMessage', subjectId: messageId, metadata: { renewalCaseId: id },
        }, tx);
      } else if (!(await tx.emailMessage.findFirst({ where: { id: messageId, renewalCaseId: id, direction: 'INBOUND' }, select: { id: true } }))) {
        throw new NotFoundException('Inbound message not found.');
      }
      return { reviewed: read };
    });
  }

  private async lockCurrentCycle(tx: Prisma.TransactionClient, row: Prisma.RenewalCaseGetPayload<{ include: typeof caseInclude }>) {
    const customer = row.subscription.customer;
    const issuerId = customer.billingEntityLiveId;
    if (!issuerId || issuerId !== customer.billingEntityId) throw new ConflictException('Assign an active issuer before sending a renewal message.');
    const issuers = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM billing_entities WHERE id = ${issuerId} AND active = TRUE FOR UPDATE`;
    if (!issuers.length) throw new ConflictException('Assign an active issuer before sending a renewal message.');
    const customers = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM customers WHERE id = ${row.subscription.customerId} AND status = 'ACTIVE'
      AND billing_entity_live_id = ${issuerId} AND billing_entity_id = ${issuerId} FOR UPDATE`;
    if (!customers.length) throw new ConflictException('Customer or issuer changed. Refresh and prepare a new message.');
    const subscriptions = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM subscriptions WHERE id = ${row.subscriptionId} AND customer_id = ${row.subscription.customerId}
      AND renewal_date = ${row.dueDate} AND status = 'ACTIVE' FOR UPDATE`;
    if (!subscriptions.length) throw new ConflictException('Subscription cycle changed. Refresh and prepare a new message.');
    const cases = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM renewal_cases WHERE id = ${row.id} AND subscription_id = ${row.subscriptionId}
      AND status = ${row.status} AND communication_revision = ${row.communicationRevision} FOR UPDATE`;
    if (!cases.length) throw new ConflictException('Renewal changed. Refresh and prepare a new message.');
  }

  private async validateRecipient(tx: Prisma.TransactionClient, customerId: string, contactId: string | null | undefined, email: string) {
    const { defaultRecipient, options } = await renewalRecipients(tx, this.emails, customerId);
    const selected = contactId === undefined ? defaultRecipient : options.find((entry) => entry.contactId === contactId && entry.email === email);
    if (!selected || selected.email !== email)
      throw new BadRequestException('The selected address is no longer registered for this customer.');
    return selected;
  }

  private async validateCc(tx: Prisma.TransactionClient, customerId: string, ccAddresses: string[]) {
    if (!ccAddresses.length) return;
    const { options } = await renewalRecipients(tx, this.emails, customerId);
    if (!ccAddressesRegistered(ccAddresses, options)) throw new BadRequestException('Every CC address must be registered for this customer.');
  }

  private async reserveCase(tx: Prisma.TransactionClient, row: RenewalCase, purpose: Purpose) {
    const changed = await tx.renewalCase.updateMany({
      where: { id: row.id, status: row.status, communicationRevision: row.communicationRevision },
      data: {
        lastCustomerContactAt: new Date(),
        ...(purpose === 'CLARIFICATION' ? { communicationRevision: { increment: 1 } } : {}),
      },
    });
    if (changed.count !== 1) throw new ConflictException('Renewal decision changed; message was not queued.');
    return purpose === 'CLARIFICATION' ? row.communicationRevision + 1 : row.communicationRevision;
  }

  private async queue(tx: Prisma.TransactionClient, input: {
    caseId: string; customerId: string; subscriptionId: string; recipient: RenewalRecipient; ccAddresses: string[]; actorId: string;
    key: string; purpose: Purpose; revision: number | null; subject: string; body: string; resendOfId?: string;
  }): Promise<CommunicationOutbox> {
    if (await isDeletedOutboxRequest(tx, 'CommunicationOutbox', input.key, null, input.resendOfId)) {
      throw new ConflictException('This sending request was deleted. Prepare a new message.');
    }
    const outboxId = randomUUID();
    const audit = await this.audit.record({
      actorType: ActorType.USER, actorId: input.actorId,
      eventKey: input.resendOfId ? 'renewal.reminder.resend_authorized' : 'renewal.reminder.human_send',
      subjectType: 'CommunicationOutbox', subjectId: outboxId,
      metadata: {
        renewalCaseId: input.caseId, recipient: input.recipient.email, contactId: input.recipient.contactId,
        ...(input.ccAddresses.length ? { ccAddresses: input.ccAddresses } : {}),
        purpose: input.purpose, caseRevision: input.revision, resendOfId: input.resendOfId,
        ...(input.resendOfId ? { duplicateRiskAcknowledged: true } : {}),
      },
    }, tx);
    return tx.communicationOutbox.create({
      data: {
        id: outboxId, customerId: input.customerId, subscriptionId: input.subscriptionId, renewalCaseId: input.caseId,
        auditEventId: audit.id, audience: 'CUSTOMER', recipient: input.recipient.email, recipientContactId: input.recipient.contactId,
        ...(input.ccAddresses.length ? { ccAddressesJson: input.ccAddresses } : {}),
        subject: input.subject, body: input.body, daysBeforeDue: 0, scheduledAt: new Date(), idempotencyKey: input.key,
        manualApprovedBy: input.actorId, purpose: input.purpose, caseRevision: input.revision, resendOfId: input.resendOfId,
      },
    });
  }
}
