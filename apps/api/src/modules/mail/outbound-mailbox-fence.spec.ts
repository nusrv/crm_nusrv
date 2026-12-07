import { jest } from '@jest/globals';
import type { MailConfiguration } from '../../generated/prisma/client';
import { lockOutboundMailbox } from './outbound-mailbox-fence';

const mailbox = { id: 'm', billingEntityId: 'issuer', scopeKey: 'BILLING_ENTITY:issuer',
  enabled: true, outboundSendEnabled: true, smtpCredentialsCiphertext: 'old-ciphertext',
  fromAddress: 'billing@example.test', fromName: 'Billing' } as MailConfiguration;

describe('final SMTP mailbox fence', () => {
  it.each([
    ['CURRENT', mailbox],
    ['CHANGED', { ...mailbox, outboundSendEnabled: false }],
    ['CHANGED', { ...mailbox, smtpCredentialsCiphertext: 'new-ciphertext' }],
    ['CHANGED', { ...mailbox, billingEntityId: 'different-issuer' }],
  ] as const)('returns %s for a locked mailbox snapshot', async (outcome, current) => {
    const tx = { $queryRaw: jest.fn(() => Promise.resolve([{ id: 'm' }])),
      mailConfiguration: { findUnique: jest.fn(() => Promise.resolve(current)) } };
    await expect(lockOutboundMailbox(tx as never, mailbox)).resolves.toBe(outcome);
    expect(tx.mailConfiguration.findUnique).toHaveBeenCalledWith({ where: { id: 'm' } });
  });
  it('never uses an old configuration when its immutable identity is deleted', async () => {
    const tx = { $queryRaw: jest.fn(() => Promise.resolve([])),
      mailConfiguration: { findUnique: jest.fn() } };
    await expect(lockOutboundMailbox(tx as never, mailbox)).resolves.toBe('MISSING');
    expect(tx.mailConfiguration.findUnique).not.toHaveBeenCalled();
  });
});
