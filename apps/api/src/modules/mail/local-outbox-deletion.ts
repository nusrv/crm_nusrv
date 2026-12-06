import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { AuditService } from '../../audit/audit.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';

export type LocalOutboxKind = 'CommunicationOutbox' | 'OperatorReplyOutbox';
export type LockedOutboxRow = {
  id: string; status: string; idempotencyKey: string; actorId?: string | null;
  resendOfId: string | null; smtpUncertain: boolean | number; attempts: number;
  emailMessageId: string | null;
};

function identity(kind: LocalOutboxKind, type: 'request' | 'resend', key: string, actorId?: string | null) {
  return createHash('sha256').update(JSON.stringify([kind, type, type === 'request' ? actorId ?? null : null, key])).digest('hex');
}

function requestIdentity(kind: LocalOutboxKind, key: string, actorId?: string | null) {
  return identity(kind, 'request', key, kind === 'OperatorReplyOutbox' ? actorId : null);
}

/** Lock the unique request/resend row before checking the durable deletion marker. */
export async function isDeletedOutboxRequest(tx: Prisma.TransactionClient, kind: LocalOutboxKind, key: string, actorId?: string | null, resendOfId?: string) {
  if (kind === 'CommunicationOutbox') {
    await tx.$queryRaw`SELECT id FROM communication_outbox WHERE idempotency_key = ${key} FOR UPDATE`;
    if (resendOfId) await tx.$queryRaw`SELECT id FROM communication_outbox WHERE resend_of_id = ${resendOfId} FOR UPDATE`;
  } else {
    await tx.$queryRaw`SELECT id FROM operator_reply_outbox WHERE actor_id = ${actorId} AND idempotency_key = ${key} FOR UPDATE`;
    if (resendOfId) await tx.$queryRaw`SELECT id FROM operator_reply_outbox WHERE resend_of_id = ${resendOfId} FOR UPDATE`;
  }
  const requestKey = requestIdentity(kind, key, actorId);
  const resendKey = resendOfId ? identity(kind, 'resend', resendOfId) : requestKey;
  const matches = await tx.$queryRaw<Array<{ identity: string }>>`
    SELECT subject_id AS identity FROM audit_events
    WHERE subject_type = 'DeletedSendIdentity' AND event_key = 'mail.outbox.identity_deleted'
      AND subject_id IN (${requestKey}, ${resendKey}) FOR UPDATE`;
  return matches.some(row => row.identity === requestKey || row.identity === resendKey);
}

/** Caller holds parent and selected outbox row locks. Keep immutable attempt/evidence events. */
export async function deleteLockedOutboxRows(tx: Prisma.TransactionClient, audit: AuditService, kind: LocalOutboxKind, rows: LockedOutboxRow[], actorId: string) {
  if (rows.some(row => row.status === 'PROCESSING')) {
    throw new ConflictException('A message is currently being sent. Retry deletion after the send attempt finishes.');
  }
  if (!rows.length) return;
  for (const row of rows) {
    const keys = [requestIdentity(kind, row.idempotencyKey, row.actorId)];
    if (row.resendOfId) keys.push(identity(kind, 'resend', row.resendOfId));
    for (const key of keys) {
      await audit.record({
        actorType: ActorType.USER, actorId, eventKey: 'mail.outbox.identity_deleted',
        subjectType: 'DeletedSendIdentity', subjectId: key,
        metadata: { kind, outboxId: row.id }, newState: { deleted: true },
      }, tx);
    }
    await audit.record({
      actorType: ActorType.USER, actorId, eventKey: 'mail.outbox.deleted',
      subjectType: kind, subjectId: row.id,
      oldState: { status: row.status, attempts: row.attempts, smtpUncertain: Boolean(row.smtpUncertain),
        emailMessageId: row.emailMessageId, resendOfId: row.resendOfId },
      newState: { deleted: true },
    }, tx);
  }
  const ids = rows.map(row => row.id);
  if (kind === 'CommunicationOutbox') await tx.communicationOutbox.deleteMany({ where: { id: { in: ids } } });
  else await tx.operatorReplyOutbox.deleteMany({ where: { id: { in: ids } } });
}
