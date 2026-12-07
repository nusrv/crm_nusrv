import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';

/** Local physical deletion; caller holds the administrative configuration lock.
 * SMTP takes the same mailbox row lock before crossing its network boundary. */
export async function retireMailbox(tx: Prisma.TransactionClient, audit: AuditService, id: string, context: MutationContext) {
  await tx.$queryRaw`SELECT id FROM mail_configurations WHERE id = ${id} FOR UPDATE`;
  const record = await tx.mailConfiguration.findUnique({ where: { id }, select: {
    id: true, label: true, billingEntityId: true, scopeKey: true, environment: true,
    lastSyncUidValidity: true, lastSyncUid: true, lastSyncedAt: true,
  } });
  if (!record) throw new NotFoundException('Mail configuration not found.');
  const renewalProcessing = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT o.id FROM communication_outbox o WHERE o.status = 'PROCESSING' AND (
      EXISTS (SELECT 1 FROM email_messages e WHERE e.id = o.email_message_id AND e.mail_configuration_id = ${id})
      OR EXISTS (SELECT 1 FROM communication_threads t WHERE t.renewal_case_id = o.renewal_case_id AND t.mail_configuration_id = ${id})
      OR EXISTS (SELECT 1 FROM customers c WHERE c.id = o.customer_id AND c.billing_entity_id = ${record.billingEntityId})
    ) LIMIT 1 FOR UPDATE`;
  const replyProcessing = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM operator_reply_outbox WHERE mail_configuration_id = ${id} AND status = 'PROCESSING' LIMIT 1 FOR UPDATE`;
  if (renewalProcessing.length || replyProcessing.length) throw new ConflictException('A message is currently being sent. Retry mailbox deletion after the send attempt finishes.');
  const safeQueued = { status: 'QUEUED' as const, smtpUncertain: false, OR: [{ attempts: 0 }, { smtpRetrySafe: true }] };
  const cancellation = { status: 'CANCELLED' as const, smtpRetrySafe: false, nextAttemptAt: null, lastError: 'Mailbox deleted by administrator.' };
  const renewalScope: Prisma.CommunicationOutboxWhereInput = { OR: [
    { emailMessage: { mailConfigurationId: id } },
    { renewalCase: { communicationThread: { mailConfigurationId: id } } },
    ...(record.billingEntityId ? [{ customer: { billingEntityId: record.billingEntityId } }] : []),
  ] };
  const cancelledRenewal = await tx.communicationOutbox.updateMany({ where: { AND: [safeQueued, renewalScope] }, data: cancellation });
  const cancelledReply = await tx.operatorReplyOutbox.updateMany({ where: { mailConfigurationId: id, ...safeQueued }, data: cancellation });
  const live = { mailConfigurationLiveId: id }, detached = { mailConfigurationLiveId: null };
  const threads = await tx.communicationThread.updateMany({ where: live, data: { ...detached,
    mailConfigurationLabelSnapshot: record.label, mailConfigurationEnvironmentSnapshot: record.environment } });
  const messages = await tx.emailMessage.updateMany({ where: live, data: detached });
  const replies = await tx.operatorReplyOutbox.updateMany({ where: live, data: detached });
  const checkpoints = await tx.mailEvidenceFolderCheckpoint.updateMany({ where: live, data: { ...detached, syncEnabled: false, lastError: 'MAILBOX_DELETED' } });
  const bindings = await tx.mailProviderEvidenceBinding.updateMany({ where: live, data: { ...detached, currentMailboxKey: null, observationEnabled: false } });
  const followups = await tx.mailDsnFollowUp.updateMany({ where: live, data: { ...detached, mailConfigurationLabelSnapshot: record.label } });
  // Reviews remain append-only. The database FK detaches their live pointer
  // on mailbox deletion; the capture-time label and evidence remain unchanged.
  const detachedReviews = await tx.mailDsnReview.count({ where: live });
  const health = await tx.integrationHealthEvent.deleteMany({ where: { mailConfigurationId: id } });
  if (record.billingEntityId) await audit.record({
    actorType: ActorType.USER, actorId: context.actorId, eventKey: 'settings.mail.issuer_override_deleted',
    subjectType: 'MailIssuerScope', subjectId: record.billingEntityId, metadata: { deletedMailboxId: id },
    newState: { dedicatedMailboxRequired: true }, ipAddress: context.ipAddress,
  }, tx);
  await tx.mailConfiguration.delete({ where: { id } });
  await audit.record({
    actorType: ActorType.USER, actorId: context.actorId, eventKey: 'settings.mail.deleted',
    subjectType: 'MailConfiguration', subjectId: id, ipAddress: context.ipAddress,
    oldState: { id, label: record.label, scope: record.scopeKey, environment: record.environment,
      lastSyncUidValidity: record.lastSyncUidValidity?.toString() ?? null, lastSyncUid: record.lastSyncUid?.toString() ?? null, lastSyncedAt: record.lastSyncedAt },
    newState: { deleted: true },
    metadata: { detachedThreads: threads.count, detachedMessages: messages.count, detachedReplies: replies.count,
      detachedCheckpoints: checkpoints.count, detachedBindings: bindings.count, detachedFollowUps: followups.count,
      detachedReviews, healthRecordsDeleted: health.count, cancelledRenewals: cancelledRenewal.count, cancelledReplies: cancelledReply.count },
  }, tx);
  return { id, deleted: true };
}
