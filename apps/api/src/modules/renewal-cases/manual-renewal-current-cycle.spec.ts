import { jest } from '@jest/globals';
import { ManualRenewalService } from './manual-renewal.service';

describe('manual renewal historical cycle protection', () => {
  it('preserves historical case but refuses preparing a new reminder for an outdated due date', async () => {
    const prisma = { renewalCase: { findUnique: jest.fn(() => Promise.resolve({
      id: 'case-1', status: 'UPCOMING', clarificationPending: false,
      dueDate: new Date('2026-12-01'), subscription: { renewalDate: new Date('2027-12-01') },
    })) } };
    const service = new ManualRenewalService(prisma as never, {} as never, {} as never);
    await expect(service.prepare('case-1')).rejects.toThrow(/historical renewal cycle/i);
  });
});

describe('QA2 manual renewal transactional queue fences', () => {
  const input = { recipient: 'billing@example.test', subject: 'Renewal', body: 'Please confirm',
    idempotencyKey: '00000000-0000-4000-8000-000000000001', expectedRevision: 0 };
  function harness(options: { actorRemoved?: boolean; issuerRemoved?: boolean }) {
    const date = new Date('2026-12-01');
    const row = { id: 'case-1', subscriptionId: 'sub-1', status: 'UPCOMING',
      clarificationPending: false, dueDate: date, communicationRevision: 0,
      subscription: { customerId: 'customer-1', renewalDate: date, status: 'ACTIVE',
        customer: { status: 'ACTIVE', billingEntityId: 'issuer-1', billingEntityLiveId: 'issuer-1' } } };
    const tx = {
      $queryRaw: jest.fn((sql: TemplateStringsArray) => {
        const text = sql.join('');
        if (text.includes('FROM users u')) return Promise.resolve(options.actorRemoved ? [] : [{ id: 'admin', displayName: 'Admin' }]);
        if (text.includes('FROM billing_entities')) return Promise.resolve(options.issuerRemoved ? [] : [{ id: 'issuer-1' }]);
        return Promise.resolve([{ id: 'locked' }]);
      }),
      communicationOutbox: { findUnique: jest.fn(() => Promise.resolve(null)), create: jest.fn() },
      renewalCase: { findUnique: jest.fn(() => Promise.resolve(row)), updateMany: jest.fn() },
    };
    const audit = { record: jest.fn() };
    const service = new ManualRenewalService({ $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as never, audit as never, {} as never);
    return { service, tx, audit };
  }
  it('rejects revoked ADMIN before attempting any queue lookup or write', async () => {
    const h = harness({ actorRemoved: true });
    await expect(h.service.send('case-1', input, 'admin')).rejects.toThrow('Current ADMIN account required');
    expect(h.tx.communicationOutbox.findUnique).not.toHaveBeenCalled();
    expect(h.tx.communicationOutbox.create).not.toHaveBeenCalled();
    expect(h.audit.record).not.toHaveBeenCalled();
  });
  it('rejects an issuer that was removed after reading the renewal case', async () => {
    const h = harness({ issuerRemoved: true });
    await expect(h.service.send('case-1', input, 'admin')).rejects.toThrow('Assign an active issuer');
    expect(h.tx.renewalCase.updateMany).not.toHaveBeenCalled();
    expect(h.tx.communicationOutbox.create).not.toHaveBeenCalled();
    expect(h.audit.record).not.toHaveBeenCalled();
  });
});
