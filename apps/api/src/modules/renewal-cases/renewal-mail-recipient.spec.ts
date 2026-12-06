import { jest } from '@jest/globals';
import { renewalRecipients } from './renewal-mail-recipient';

function contact(id: string, role: string, email: string | null) {
  return { id, role, email, name: id.toUpperCase() };
}

function harness(contacts: ReturnType<typeof contact>[], fallback: string | null, channels: Array<{ email: string; holderName: string | null; role: string; primary: boolean; active: boolean; contactId: string | null; contact: null }> = []) {
  const findMany = jest.fn((query: unknown) => { void query; return Promise.resolve(contacts); });
  const resolvePrimaryRecipient = jest.fn((customerId: string, tx: unknown) => {
    void customerId; void tx;
    return Promise.resolve(fallback ? { email: fallback } : null);
  });
  return {
    db: { customerContact: { findMany }, customerEmailAddress: { findMany: jest.fn(() => Promise.resolve(channels)) } },
    emails: { resolvePrimaryRecipient },
    findMany,
  };
}

describe('P1 registered renewal recipients (OD-1)', () => {
  it('prioritizes the active nonprimary billing channel and its holder', async () => {
    const h = harness([contact('owner', 'PRIMARY', 'owner@example.test')], null, [
      { email: 'owner@example.test', holderName: 'Owner', role: 'PRIMARY', primary: true, active: true, contactId: null, contact: null },
      { email: 'billing@example.test', holderName: 'Accountant', role: 'BILLING', primary: false, active: true, contactId: null, contact: null },
    ]);
    const result = await renewalRecipients(h.db as never, h.emails as never, 'customer-1');
    expect(result.defaultRecipient).toMatchObject({ email: 'billing@example.test', name: 'Accountant', role: 'BILLING' });
  });
  it('does not revive an inactive channel through a legacy contact', async () => {
    const h = harness([contact('billing', 'BILLING', 'billing@example.test')], 'billing@example.test', [
      { email: 'billing@example.test', holderName: 'Accountant', role: 'BILLING', primary: false, active: false, contactId: null, contact: null },
    ]);
    const result = await renewalRecipients(h.db as never, h.emails as never, 'customer-1');
    expect(result.options).toEqual([]);
    expect(result.defaultRecipient).toBeNull();
  });
  it('prefers active BILLING even when a PRIMARY contact appears first', async () => {
    const h = harness([
      contact('primary-1', 'PRIMARY', 'primary@example.test'),
      contact('billing-1', 'BILLING', 'billing@example.test'),
      contact('other-1', 'TECHNICAL', 'technical@example.test'),
    ], 'main@example.test');
    const result = await renewalRecipients(h.db as never, h.emails as never, 'customer-1');
    expect(result.defaultRecipient).toMatchObject({
      contactId: 'billing-1', role: 'BILLING', email: 'billing@example.test',
    });
    expect(result.options.map((entry) => entry.email)).toEqual([
      'primary@example.test', 'billing@example.test', 'technical@example.test', 'main@example.test',
    ]);
    expect(h.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { customerId: 'customer-1', active: true },
    }));
  });

  it('falls back to PRIMARY and then to the customer main email', async () => {
    const withPrimary = harness([contact('primary-1', 'PRIMARY', 'primary@example.test')], 'main@example.test');
    const primary = await renewalRecipients(withPrimary.db as never, withPrimary.emails as never, 'customer-1');
    expect(primary.defaultRecipient?.email).toBe('primary@example.test');

    const noContacts = harness([], 'main@example.test');
    const fallback = await renewalRecipients(noContacts.db as never, noContacts.emails as never, 'customer-1');
    expect(fallback.defaultRecipient).toMatchObject({
      contactId: null, role: 'CUSTOMER_EMAIL', email: 'main@example.test',
    });
  });

  it('filters invalid and missing contact addresses rather than selecting them', async () => {
    const h = harness([
      contact('bad-1', 'BILLING', 'not-an-email'),
      contact('missing-1', 'PRIMARY', null),
      contact('valid-1', 'TECHNICAL', 'valid@example.test'),
    ], null);
    const result = await renewalRecipients(h.db as never, h.emails as never, 'customer-1');
    expect(result.defaultRecipient).toBeNull();
    expect(result.options).toHaveLength(1);
    expect(result.options[0]?.email).toBe('valid@example.test');
  });
});
