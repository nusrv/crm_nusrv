import { jest } from '@jest/globals';
import { MailOutboundService } from './mail-outbound.service';
import { OperatorReplyOutboundService } from '../communications/operator-reply-outbound.service';

const MAILBOX = { id: 'mail-1', billingEntityId: 'issuer-1', scopeKey: 'BILLING_ENTITY:issuer-1',
  enabled: true, outboundSendEnabled: true, fromAddress: 'billing@example.test', fromName: 'Billing' };
const LEASE = new Date('2026-11-23T12:00:00.000Z');
const EVIDENCE = {
  messageId: '<outbound@example.test>',
  mailConfigurationId: 'mail-1',
  recipient: 'billing@example.test',
  authorizedBy: 'admin-1',
};

function attemptRow(resendOfId: string | null) {
  return {
    resendOfId,
    audience: 'CUSTOMER',
    manualApprovedBy: 'admin-1',
    actorId: 'admin-1',
    threadId: 'thread-1',
    recipient: EVIDENCE.recipient,
    recipientContactId: 'contact-1',
    attempts: 0,
    customerId: 'customer-1',
    subscriptionId: 'subscription-1',
    customer: { billingEntityId: 'issuer-1' },
    thread: { customerId: 'customer-1' },
    renewalCase: { dueDate: new Date('2026-11-30T00:00:00.000Z') },
    purpose: 'REMINDER',
    caseRevision: null,
  };
}

type WorkerAttempt = {
  markAttempt(
    id: string,
    lease: Date,
    evidence: typeof EVIDENCE,
    row: ReturnType<typeof attemptRow>,
    mailbox: typeof MAILBOX,
  ): Promise<string | null>;
};

function harness(prototype: object, table: 'communicationOutbox' | 'operatorReplyOutbox', acceptance: boolean) {
  const calls: string[] = [];
  const findMany = jest.fn(() => {
    calls.push('check-original-evidence');
    return Promise.resolve(acceptance ? [{ metadata: { acceptance: { source: 'smtp' } } }] : []);
  });
  const updateMany = jest.fn((input: { data: { status?: string } }) => {
    calls.push(input.data.status === 'CANCELLED' ? 'cancel-superseded' : 'reserve-attempt');
    return Promise.resolve({ count: 1 });
  });
  const queryRaw = jest.fn((sql: TemplateStringsArray) => {
    if (sql.join('?').includes('FROM roles WHERE')) {
      calls.push('lock-admin-role');
      return Promise.resolve([{ id: 'role-1' }]);
    }
    if (sql.join('?').includes('FROM users u')) {
      calls.push('lock-operator');
      return Promise.resolve([{ id: 'admin-1' }]);
    }
    if (sql.join('?').includes('FROM mail_configurations')) {
      calls.push('lock-mailbox');
      return Promise.resolve([{ id: 'mail-1' }]);
    }
    if (sql.join('?').includes('FROM customers WHERE')) {
      calls.push('lock-customer-issuer');
      return Promise.resolve([{ id: 'customer-1' }]);
    }
    if (sql.join('?').includes('FROM subscriptions s')) {
      calls.push('lock-current-cycle');
      return Promise.resolve([{ id: 'subscription-1' }]);
    }
    if (sql.join('?').includes('FROM communication_threads WHERE')) {
      calls.push('lock-thread');
      return Promise.resolve([{ id: 'thread-1' }]);
    }
    if (sql.join('?').includes(table === 'communicationOutbox' ? 'FROM communication_outbox WHERE' : 'FROM operator_reply_outbox WHERE')) {
      calls.push('lock-original');
      return Promise.resolve([{ id: 'original-1' }]);
    }
    throw new Error('Unexpected SQL in attempt fixture: ' + sql.join('?'));
  });
  const record = jest.fn((event: { eventKey: string }) => {
    calls.push(event.eventKey.endsWith('.cancelled') ? 'audit-cancellation' : 'audit-attempt');
    return Promise.resolve({ id: 'audit-1' });
  });
  const tx = {
    $queryRaw: queryRaw,
    mailConfiguration: { findUnique: jest.fn(() => { calls.push('verify-mailbox'); return Promise.resolve(MAILBOX); }) },
    customerContact: { findMany: jest.fn(() => Promise.resolve([])) },
    customerEmailAddress: { findMany: jest.fn(() => {
      calls.push('verify-recipient');
      return Promise.resolve([{ email: EVIDENCE.recipient, holderName: 'Billing', role: 'BILLING', primary: true,
        active: true, contactId: 'contact-1', contact: { customerId: 'customer-1', active: true, name: 'Billing', role: 'BILLING' } }]);
    }) },
    auditEvent: { findMany },
    communicationOutbox: { updateMany },
    operatorReplyOutbox: { updateMany },
  };
  const prisma = {
    $transaction: <T>(callback: (transaction: typeof tx) => Promise<T>): Promise<T> => callback(tx),
  };
  const service = Object.assign(Object.create(prototype) as object, {
    prisma, audit: { record },
    emailResolution: { resolvePrimaryRecipient: jest.fn(() => {
      calls.push('verify-recipient');
      return Promise.resolve({ email: EVIDENCE.recipient });
    }) },
  }) as unknown as WorkerAttempt;
  return { service, calls, findMany, updateMany, queryRaw, record, table };
}

describe.each([
  ['renewal customer outbox', MailOutboundService.prototype, 'communicationOutbox'],
  ['operator reply outbox', OperatorReplyOutboundService.prototype, 'operatorReplyOutbox'],
] as const)('P1 late-acceptance resend barrier — %s', (_label, prototype, table) => {
  it('does not mark a new SMTP attempt if the original was accepted before the attempt boundary', async () => {
    const h = harness(prototype, table, true);
    const result = await h.service.markAttempt('resend-1', LEASE, EVIDENCE, attemptRow('original-1'), MAILBOX);
    expect(result).toBeNull();
    const cycleLock = ['lock-admin-role', 'lock-operator', 'lock-mailbox', 'verify-mailbox', 'lock-customer-issuer',
      table === 'communicationOutbox' ? 'lock-current-cycle' : 'lock-thread', 'verify-recipient'];
    expect(h.calls).toEqual([...cycleLock, 'lock-original', 'check-original-evidence', 'cancel-superseded', 'audit-cancellation']);
    expect(h.updateMany).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.updateMany.mock.calls[0]![0].data.status).toBe('CANCELLED');
  });

  it('locks the original before starting an explicitly authorized resend with no acceptance evidence', async () => {
    const h = harness(prototype, table, false);
    const result = await h.service.markAttempt('resend-1', LEASE, EVIDENCE, attemptRow('original-1'), MAILBOX);
    expect(result).toMatch(/^[a-f0-9-]{36}$/i);
    const cycleLock = ['lock-admin-role', 'lock-operator', 'lock-mailbox', 'verify-mailbox', 'lock-customer-issuer',
      table === 'communicationOutbox' ? 'lock-current-cycle' : 'lock-thread', 'verify-recipient'];
    expect(h.calls).toEqual([...cycleLock, 'lock-original', 'check-original-evidence', 'reserve-attempt', 'audit-attempt']);
    expect(h.updateMany).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledTimes(1);
  });

  it('does not unnecessarily lock or inspect another outbox for an ordinary first send', async () => {
    const h = harness(prototype, table, true);
    const result = await h.service.markAttempt('ordinary-1', LEASE, EVIDENCE, attemptRow(null), MAILBOX);
    expect(result).toMatch(/^[a-f0-9-]{36}$/i);
    const cycleLock = ['lock-admin-role', 'lock-operator', 'lock-mailbox', 'verify-mailbox', 'lock-customer-issuer',
      table === 'communicationOutbox' ? 'lock-current-cycle' : 'lock-thread', 'verify-recipient'];
    expect(h.calls).toEqual([...cycleLock, 'reserve-attempt', 'audit-attempt']);
    expect(h.queryRaw).toHaveBeenCalledTimes(5);
    expect(h.findMany).not.toHaveBeenCalled();
  });
});

/**
 * This tests the opposite side of the resend barrier. Even when the original
 * lease has been quarantined, its SMTP acceptance audit must commit under the
 * same original-row lock that markAttempt() uses for a proposed resend.
 * Synthetic transaction mock: isolated MariaDB must still prove lock ordering.
 */
describe.each([
  ['renewal customer outbox', MailOutboundService.prototype, 'communicationOutbox'],
  ['operator reply outbox', OperatorReplyOutboundService.prototype, 'operatorReplyOutbox'],
] as const)('P1 late original SMTP acceptance serialization — %s', (_label, prototype, table) => {
  it('locks the original row before recording acceptance even after ownership was lost', async () => {
    const events: string[] = [];
    const updateMany = jest.fn(() => {
      events.push('update-original');
      return Promise.resolve({ count: 0 });
    });
    const record = jest.fn((event: { eventKey: string }) => {
      events.push(event.eventKey === 'mail.send.ownership_lost_after_transmission' ||
        event.eventKey === 'communication.reply.ownership_lost_after_transmission'
        ? 'audit-late-ownership' : 'audit-original-acceptance');
      return Promise.resolve({ id: 'audit-1' });
    });
    const tx = {
      $queryRaw: jest.fn(() => {
        events.push('lock-original');
        return Promise.resolve([{ id: 'original-1' }]);
      }),
      communicationOutbox: { updateMany },
      operatorReplyOutbox: { updateMany },
    };
    const service = Object.assign(Object.create(prototype) as object, {
      prisma: { $transaction: <T>(callback: (client: typeof tx) => Promise<T>): Promise<T> => callback(tx) },
      audit: { record },
      health: { record: jest.fn(() => Promise.resolve(undefined)) },
    }) as unknown as {
      recordSuccess(...args: unknown[]): Promise<boolean>;
    };
    const accepted = { source: 'smtp', responseCode: 250 };
    const args: unknown[] = ['original-1', 'mail-1', LEASE, 'attempt-1', accepted];
    if (table === 'communicationOutbox') {
      args.push({ purpose: 'REMINDER', caseRevision: null, renewalCaseId: 'case-1' });
    }
    const result = await service.recordSuccess(...args);
    expect(result).toBe(false);
    expect(events[0]).toBe('lock-original');
    expect(events[1]).toBe('update-original');
    expect(events[2]).toBe('audit-original-acceptance');
    const acceptedAudit = record.mock.calls.find(([event]) => event.eventKey ===
      (table === 'communicationOutbox' ? 'mail.send.succeeded' : 'communication.reply.delivered'));
    expect(acceptedAudit?.[0]).toMatchObject({
      metadata: { acceptance: { source: 'smtp', responseCode: 250 }, applied: false },
    });
  });
});
