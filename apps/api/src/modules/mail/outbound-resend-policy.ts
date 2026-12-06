import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client';

export const resendAuthorizationSchema = z.object({
  idempotencyKey: z.uuid(),
  acknowledgeDuplicateRisk: z.literal(true),
}).strict();

export async function hasRecordedSmtpAcceptance(
  db: Pick<Prisma.TransactionClient, 'auditEvent'>,
  subjectType: 'CommunicationOutbox' | 'OperatorReplyOutbox',
  subjectId: string,
) {
  const outcomes = await db.auditEvent.findMany({
    where: { subjectType, subjectId, eventKey: subjectType === 'CommunicationOutbox'
      ? { in: ['mail.send.succeeded', 'mail.send.partial_acceptance'] } : 'communication.reply.delivered' },
    select: { metadata: true, eventKey: true, actorType: true },
  });
  return outcomes.some(({ metadata, eventKey, actorType }) => {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
    if (eventKey === 'mail.send.partial_acceptance' && actorType === 'SYSTEM') return true;
    const { acceptance } = metadata;
    return acceptance && typeof acceptance === 'object' && !Array.isArray(acceptance) &&
      acceptance.source === 'smtp';
  });
}
