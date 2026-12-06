import { jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { deleteLockedOutboxRows, isDeletedOutboxRequest } from './local-outbox-deletion';

describe('QA2 deleted outbound request identity', () => {
  const row = { id: 'out', status: 'FAILED', idempotencyKey: 'idem', actorId: 'admin', resendOfId: 'original',
    smtpUncertain: true, attempts: 1, emailMessageId: 'message' };
  function fixture() {
    const markers = new Set<string>();
    const audit = { record: jest.fn((event: { subjectType: string; subjectId: string }) => {
      if (event.subjectType === 'DeletedSendIdentity') markers.add(event.subjectId);
      return Promise.resolve({});
    }) };
    const tx = { $queryRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) =>
      Promise.resolve(strings.join('').includes('FROM audit_events') ? values.filter(key => markers.has(String(key))).map(key => ({ identity: key })) : [])),
      communicationOutbox: { deleteMany: jest.fn() }, operatorReplyOutbox: { deleteMany: jest.fn() } };
    return { audit, tx, markers };
  }
  it('retains request and resend guards after physically deleting an operator reply', async () => {
    const f = fixture();
    await deleteLockedOutboxRows(f.tx as never, f.audit as never, 'OperatorReplyOutbox', [row], 'admin');
    expect(f.tx.operatorReplyOutbox.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['out'] } } });
    expect(await isDeletedOutboxRequest(f.tx as never, 'OperatorReplyOutbox', 'idem', 'admin')).toBe(true);
    expect(await isDeletedOutboxRequest(f.tx as never, 'OperatorReplyOutbox', 'new', 'another-admin', 'original')).toBe(true);
    expect(await isDeletedOutboxRequest(f.tx as never, 'OperatorReplyOutbox', 'idem', 'another-admin')).toBe(false);
  });
  it('suppresses a repeated automated or manual renewal key after deletion', async () => {
    const f = fixture();
    await deleteLockedOutboxRows(f.tx as never, f.audit as never, 'CommunicationOutbox', [row], 'admin');
    expect(await isDeletedOutboxRequest(f.tx as never, 'CommunicationOutbox', 'idem')).toBe(true);
  });
  it('does not erase an active send', async () => {
    const f = fixture();
    await expect(deleteLockedOutboxRows(f.tx as never, f.audit as never, 'CommunicationOutbox', [{ ...row, status: 'PROCESSING' }], 'admin')).rejects.toBeInstanceOf(ConflictException);
    expect(f.tx.communicationOutbox.deleteMany).not.toHaveBeenCalled();
    expect(f.audit.record).not.toHaveBeenCalled();
  });
});
