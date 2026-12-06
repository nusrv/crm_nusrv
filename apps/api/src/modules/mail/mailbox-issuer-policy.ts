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

/** A configured identity is pinned once used; credentials can rotate, identities cannot. */
export function sameMailboxIdentity(a: MailConfiguration, b: MailConfiguration): boolean {
  return a.id === b.id && a.billingEntityId === b.billingEntityId && a.scopeKey === b.scopeKey &&
    a.environment === b.environment && key(a.smtpHost) === key(b.smtpHost) && a.smtpPort === b.smtpPort &&
    a.smtpSecure === b.smtpSecure && key(a.smtpUsername) === key(b.smtpUsername) && key(a.fromAddress) === key(b.fromAddress) &&
    key(a.imapHost) === key(b.imapHost) && a.imapPort === b.imapPort && a.imapSecure === b.imapSecure &&
    key(a.imapUsername) === key(b.imapUsername) && a.imapFolder === b.imapFolder;
}
export function sameOutboundConnection(a: MailConfiguration, b: MailConfiguration): boolean {
  return sameMailboxIdentity(a, b) && a.enabled === b.enabled && a.outboundSendEnabled === b.outboundSendEnabled &&
    a.smtpCredentialsCiphertext === b.smtpCredentialsCiphertext && a.fromName === b.fromName &&
    a.outboundSendCutoverAt?.getTime() === b.outboundSendCutoverAt?.getTime();
}
export function sameInboundConnection(a: MailConfiguration, b: MailConfiguration): boolean {
  return sameMailboxIdentity(a, b) && a.enabled === b.enabled && a.inboundSyncEnabled === b.inboundSyncEnabled &&
    a.imapCredentialsCiphertext === b.imapCredentialsCiphertext;
}
