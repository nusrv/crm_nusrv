import { jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { RenewalCasesService } from './renewal-cases.service';
import { RenewalCasesController } from './renewal-cases.controller';
import { REQUIRED_ROLES_KEY } from '../../identity/auth.constants';

describe('QA2 renewal deletion', () => {
  function fixture(status = 'DELIVERED') {
    const record = { id: 'r', subscriptionId: 's', dueDate: new Date('2026-12-10T00:00:00Z'), status: 'FULFILLED' };
    const tx = {
      $queryRaw: jest.fn<() => Promise<unknown[]>>()
        .mockResolvedValueOnce([{ id: 's' }]).mockResolvedValueOnce([{ id: 'r' }])
        .mockResolvedValueOnce([{ id: 'out', status, smtpUncertain: 0, idempotencyKey: 'key', resendOfId: null, attempts: 1, emailMessageId: 'm' }]),
      renewalCase: { findUnique: jest.fn(() => Promise.resolve(record)), delete: jest.fn() },
      invoice: { updateMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      communicationOutbox: { deleteMany: jest.fn() },
      renewalHold: { deleteMany: jest.fn() }, renewalEvaluationDecision: { deleteMany: jest.fn() },
    };
    const audit = { record: jest.fn() };
    const prisma = { renewalCase: { findUnique: jest.fn(() => Promise.resolve({ subscriptionId: 's' })) },
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) };
    return { tx, audit, service: new RenewalCasesService(prisma as never, audit as never, {} as never, {} as never) };
  }
  it('allows ADMIN only', () => {
    expect(Reflect.getMetadata(REQUIRED_ROLES_KEY, controllerHandler(RenewalCasesController.prototype, 'remove'))).toEqual(['ADMIN']);
  });
  it('deletes a selected renewal without changing its subscription or deleting its invoices or canonical emails', async () => {
    const f = fixture();
    await expect(f.service.remove('r', { actorId: 'admin' })).resolves.toEqual({ id: 'r', deleted: true });
    expect(f.tx.invoice.updateMany).toHaveBeenCalledWith({ where: { sourceRenewalCaseId: 'r' },
      data: { sourceRenewalCaseId: null, renewalOfficialKey: null, revision: { increment: 1 } } });
    expect(f.tx.renewalCase.delete).toHaveBeenCalledWith({ where: { id: 'r' } });
    expect(f.audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'renewal.case.deleted',
      subjectType: 'RenewalCycle', subjectId: 's:2026-12-10', metadata: expect.objectContaining({ detachedInvoices: 1 }) as unknown }), f.tx);
  });
  it('does not delete a renewal while an outbound send owns an active lease', async () => {
    const f = fixture('PROCESSING');
    await expect(f.service.remove('r', { actorId: 'admin' })).rejects.toBeInstanceOf(ConflictException);
    expect(f.tx.renewalCase.delete).not.toHaveBeenCalled();
    expect(f.audit.record).not.toHaveBeenCalled();
  });
});

// Read the original decorated function without extracting an unbound method.
function controllerHandler(prototype: object, name: string): object {
  const handler: unknown = Object.getOwnPropertyDescriptor(prototype, name)?.value;
  if (typeof handler !== 'function') throw new Error('Missing controller handler: ' + name);
  return handler;
}
