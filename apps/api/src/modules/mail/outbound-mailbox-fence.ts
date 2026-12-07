import type { MailConfiguration, Prisma } from '../../generated/prisma/client';
import { sameOutboundConnection } from './mailbox-issuer-policy';

export class MailboxChangedBeforeAttemptError extends Error {}

/** Lock the same mailbox row used by local retirement before making the final
 * attempt reservation. No lock is held across SMTP; once an attempt is recorded,
 * the processing lease protects its connection. Temporary changes defer, while
 * an absent immutable mailbox identity can never be substituted. */
export async function lockOutboundMailbox(
  tx: Prisma.TransactionClient, expected: MailConfiguration,
): Promise<'CURRENT' | 'CHANGED' | 'MISSING'> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM mail_configurations WHERE id = ${expected.id} FOR UPDATE`;
  if (!rows.length) return 'MISSING';
  const current = await tx.mailConfiguration.findUnique({ where: { id: expected.id } });
  if (!current) return 'MISSING';
  if (!sameOutboundConnection(current, expected)) return 'CHANGED';
  return 'CURRENT';
}
