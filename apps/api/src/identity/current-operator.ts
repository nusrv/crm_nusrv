import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

/** Historical actor IDs intentionally survive deletion of authentication accounts.
 * Recheck and lock the current account before creating a new attributed operation,
 * rather than treating a historical ID as authentication or authorization. */
export async function requireCurrentOperator(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; displayName: string }>>`
    SELECT u.id, u.display_name AS displayName FROM users u
    JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
    WHERE u.id = ${id} AND u.active = TRUE AND r.code = 'ADMIN' FOR UPDATE`;
  const actor = rows[0];
  if (!actor || actor.id !== id) throw new ForbiddenException('Current ADMIN account required.');
  return actor;
}
