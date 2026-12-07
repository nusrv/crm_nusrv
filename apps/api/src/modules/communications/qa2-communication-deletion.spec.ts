import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { CommunicationThreadsService } from './communication-threads.service';
import { CommunicationThreadsController } from './communication-threads.controller';
import { REQUIRED_ROLES_KEY } from '../../identity/auth.constants';

describe('QA2 local communication deletion', () => {
  function fixture(linked = false) {
    const row = { id: 'm', imapIdentityKey: 'v1:identity', externalMessageId: '<id@example.test>',
      direction: 'INBOUND', occurredAt: new Date('2026-12-06'), renewalCaseId: 'r', mailConfigurationId: 'mail' };
    const tx = {
      $queryRaw: jest.fn<() => Promise<unknown[]>>()
        .mockResolvedValueOnce([{ id: 'mail' }]).mockResolvedValueOnce([{ id: 't' }])
        .mockResolvedValueOnce(linked ? [{ id: 'out', status: 'DELIVERED', idempotencyKey: 'key', resendOfId: null, smtpUncertain: false, attempts: 1, emailMessageId: 'm' }] : [])
        .mockResolvedValueOnce([]),
      emailMessage: { findMany: jest.fn(() => Promise.resolve([row])), deleteMany: jest.fn(),
        findFirst: jest.fn(() => Promise.resolve(null)) },
      communicationOutbox: { deleteMany: jest.fn() }, operatorReplyOutbox: { deleteMany: jest.fn() },
      classificationReview: { deleteMany: jest.fn() }, aiRoutingDecision: { deleteMany: jest.fn() }, aiClassification: { deleteMany: jest.fn() },
      communicationThread: { delete: jest.fn(), update: jest.fn() },
    };
    const audit = { record: jest.fn() };
    const prisma = { communicationThread: { findUnique: jest.fn(() => Promise.resolve({ mailConfigurationId: 'mail' })) },
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) };
    return { tx, audit, service: new CommunicationThreadsService(prisma as never, audit as never, {} as never) };
  }
  it('limits deletion to ADMIN', () => {
    for (const handler of [controllerHandler(CommunicationThreadsController.prototype, 'remove'), controllerHandler(CommunicationThreadsController.prototype, 'removeMessage')]) {
      expect(Reflect.getMetadata(REQUIRED_ROLES_KEY, handler)).toEqual(['ADMIN']);
    }
  });
  it('deletes one message and leaves a durable mailbox identity marker', async () => {
    const f = fixture();
    await expect(f.service.remove('t', 'admin', 'm')).resolves.toEqual({ id: 'm', deleted: true });
    expect(f.tx.emailMessage.deleteMany).toHaveBeenCalledWith({ where: { threadId: 't', id: { in: ['m'] } } });
    expect(f.tx.communicationThread.delete).not.toHaveBeenCalled();
    expect(f.audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'communication.message.deleted',
      subjectType: 'ImapMessageIdentity', subjectId: 'v1:identity' }), f.tx);
  });
  it('deletes an independent conversation without touching an unrelated renewal', async () => {
    const f = fixture();
    await expect(f.service.remove('t', 'admin')).resolves.toEqual({ id: 't', deleted: true });
    expect(f.tx.communicationThread.delete).toHaveBeenCalledWith({ where: { id: 't' } });
  });
  it('deletes selected linked sending records while retaining audit evidence and request tombstones', async () => {
    const f = fixture(true);
    await expect(f.service.remove('t', 'admin')).resolves.toEqual({ id: 't', deleted: true });
    expect(f.tx.communicationOutbox.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['out'] } } });
    expect(f.audit.record).toHaveBeenCalledWith(expect.objectContaining({ subjectType: 'DeletedSendIdentity', eventKey: 'mail.outbox.identity_deleted' }), f.tx);
    expect(f.audit.record).toHaveBeenCalledWith(expect.objectContaining({ subjectType: 'CommunicationOutbox', subjectId: 'out', eventKey: 'mail.outbox.deleted' }), f.tx);
  });
  it('does not delete a message outside the selected thread', async () => {
    const f = fixture();
    f.tx.emailMessage.findMany.mockResolvedValue([]);
    await expect(f.service.remove('t', 'admin', 'other')).rejects.toBeInstanceOf(NotFoundException);
    expect(f.tx.emailMessage.deleteMany).not.toHaveBeenCalled();
  });
});

// Read the original decorated function without extracting an unbound method.
function controllerHandler(prototype: object, name: string): object {
  const handler: unknown = Object.getOwnPropertyDescriptor(prototype, name)?.value;
  if (typeof handler !== 'function') throw new Error('Missing controller handler: ' + name);
  return handler;
}
