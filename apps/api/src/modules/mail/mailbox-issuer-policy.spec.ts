import { conflictingMailbox, isIssuerMailbox } from './mailbox-issuer-policy';
const row = { id: 'a', billingEntityId: 'issuer-a', enabled: true, inboundSyncEnabled: true, outboundSendEnabled: false, smtpUsername: 'billing@example.test', imapUsername: 'billing@example.test', fromAddress: 'billing@example.test' };
describe('issuer mailbox boundary', () => {
  it('rejects GLOBAL or another issuer for an issuer-specific message', () => {
    expect(isIssuerMailbox(row, 'issuer-a')).toBe(true);
    expect(isIssuerMailbox(row, 'issuer-b')).toBe(false);
    expect(isIssuerMailbox({ billingEntityId: null }, 'issuer-a')).toBe(false);
  });
  it('blocks reuse of a live mailbox or From address across configurations, not inactive history', () => {
    expect(conflictingMailbox(row, [{ ...row, id: 'b', billingEntityId: 'issuer-b', fromAddress: 'BILLING@example.test' }])).toBe(true);
    expect(conflictingMailbox(row, [{ ...row, id: 'b', enabled: false }])).toBe(false);
    expect(conflictingMailbox(row, [row])).toBe(false);
    expect(conflictingMailbox(row, [{ ...row, id: 'b', smtpUsername: 'other@example.test', imapUsername: 'other@example.test', fromAddress: 'other@example.test' }])).toBe(false);
  });
});
