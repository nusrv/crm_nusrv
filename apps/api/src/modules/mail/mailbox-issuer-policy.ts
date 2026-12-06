import type { MailConfiguration, Prisma } from '../../generated/prisma/client';

export type MailboxIdentity = Pick<MailConfiguration, 'id' | 'billingEntityId' | 'enabled' | 'outboundSendEnabled' | 'inboundSyncEnabled' | 'smtpUsername' | 'imapUsername' | 'fromAddress'>;
const key = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const operational = (row: MailboxIdentity) => row.enabled && (row.outboundSendEnabled || row.inboundSyncEnabled);

/** Shared addresses cannot be treated as distinct physical mailboxes, even on different host aliases. */
export function conflictingMailbox(candidate: MailboxIdentity, rows: readonly MailboxIdentity[]): boolean {
  if (!operational(candidate)) return false;
  const addresses = new Set([candidate.smtpUsername, candidate.imapUsername, candidate.fromAddress].map(key).filter(Boolean));
  return rows.some(row => row.id !== candidate.id && operational(row) &&
    [row.smtpUsername, row.imapUsername, row.fromAddress].some(value => addresses.has(key(value))));
}

export async function hasMailboxConflict(db: Pick<Prisma.TransactionClient, 'mailConfiguration'>, candidate: MailboxIdentity): Promise<boolean> {
  const rows = await db.mailConfiguration.findMany({ where: { enabled: true, OR: [{ outboundSendEnabled: true }, { inboundSyncEnabled: true }] },
    select: { id: true, billingEntityId: true, enabled: true, outboundSendEnabled: true, inboundSyncEnabled: true, smtpUsername: true, imapUsername: true, fromAddress: true } });
  return conflictingMailbox(candidate, rows);
}

export function isIssuerMailbox(config: Pick<MailConfiguration, 'billingEntityId'>, issuerId: string): boolean {
  return Boolean(issuerId && config.billingEntityId === issuerId);
}
