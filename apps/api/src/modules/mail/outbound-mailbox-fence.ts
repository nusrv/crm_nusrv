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

/** The last human-approval fence precedes mailbox/customer/outbox locks. Staff
 * administration takes the ADMIN role lock first as well. A revoked account
 * cannot start a new SMTP attempt even if an earlier eligibility read passed. */
export async function lockDispatchOperator(tx: Prisma.TransactionClient, actorId: string | null): Promise<boolean> {
  if (!actorId) return false;
  await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.id = ${actorId} AND u.active = TRUE AND r.code = 'ADMIN' FOR UPDATE`;
  return rows.length === 1;
}
