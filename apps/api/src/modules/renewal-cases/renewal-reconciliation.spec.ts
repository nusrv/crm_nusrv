import { jest } from '@jest/globals';
import { RenewalEngineService } from './renewal-engine.service';
import { BusinessTimeService } from '../../time/business-time.service';
import { RenewalTemplateRenderer } from './renewal-template.renderer';

describe('R6 bounded case-only reconciliation', () => {
  const asOf = new Date('2026-12-03T08:00:00Z');
  function harness(options: { existing?: boolean; active?: boolean; deleted?: boolean } = {}) {
    const subscription = { id: 'sub-1', customerId: 'customer-1', startDate: new Date('2025-11-30'), renewalDate: new Date('2026-11-30'), billingFrequency: 'ANNUAL', renewalIntervalMonths: 12 };
    const create = jest.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({ id: 'case-1', ...data }));
    const outbox = jest.fn();
    const tx = { $queryRaw: jest.fn(() => Promise.resolve(options.active === false || options.deleted ? [] : [{ id: subscription.id }])),
      subscription: { findFirst: jest.fn(() => Promise.resolve(subscription)) },
      renewalCase: { findUnique: jest.fn(() => Promise.resolve(options.existing ? { id: 'existing' } : null)), create },
      communicationOutbox: { create: outbox } };
    const prisma = { $queryRaw: jest.fn(() => Promise.resolve([{ id: subscription.id, customerId: subscription.customerId }])),
      reminderRule: { findMany: jest.fn(() => Promise.resolve([{ daysBeforeDue: 30 }])) },
      notificationRule: { findMany: jest.fn(() => Promise.resolve([])) },
      $transaction: (fn: (client: typeof tx) => unknown) => Promise.resolve(fn(tx)) };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit' })) };
    const engine = new RenewalEngineService(prisma as never, audit as never, new BusinessTimeService({ getOrThrow: () => 'Asia/Amman' } as never), { now: () => asOf }, new RenewalTemplateRenderer(), {} as never);
    return { engine, create, outbox, audit };
  }
  it('creates and audits a missing overdue current cycle with no mail', async () => {
    const h = harness();
    await expect(h.engine.reconcileCases({ trigger: 'manual', actorId: 'admin', asOf })).resolves.toEqual({ casesCreated: 1, limitReached: false });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.outbox).not.toHaveBeenCalled();
    expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'renewal.case.created' }), expect.anything());
  });
  it('skips existing and newly inactive candidates', async () => {
    for (const options of [{ existing: true }, { active: false }, { deleted: true }]) {
      const h = harness(options);
      await expect(h.engine.reconcileCases({ asOf })).resolves.toEqual({ casesCreated: 0, limitReached: false });
      expect(h.create).not.toHaveBeenCalled();
      expect(h.outbox).not.toHaveBeenCalled();
    }
  });
});
