import { jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { REQUIRED_ROLES_KEY } from '../../identity/auth.constants';
import { RenewalConfigurationController } from './renewal-configuration.controller';
import { RenewalConfigurationService } from './renewal-configuration.service';

describe('RenewalConfigurationService', () => {
  it('validates and audits reminder template changes', async () => {
    const oldState = {
      id: 'template-id',
      subjectTemplate: '{{subscriptionName}}',
      bodyTemplate: '{{renewalDate}}',
    };
    const updated = { ...oldState, bodyTemplate: '{{customerCompany}} {{renewalDate}}' };
    const tx = { renewalTemplate: { update: jest.fn(() => Promise.resolve(updated)) } };
    const prisma = {
      renewalTemplate: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const renderer = { validate: jest.fn() };
    const service = new RenewalConfigurationService(
      prisma as never,
      audit as never,
      renderer as never,
    );
    expect(
      await service.updateTemplate(
        'template-id',
        { bodyTemplate: updated.bodyTemplate },
        { actorId: 'admin-id' },
      ),
    ).toBe(updated);
    expect(renderer.validate).toHaveBeenCalledWith(updated.bodyTemplate);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: 'renewal.template.updated' }),
      tx,
    );
  });

  it('restricts all configuration deletion routes to ADMIN', () => {
    for (const handler of [controllerHandler(RenewalConfigurationController.prototype, 'removeReminderRule'),
      controllerHandler(RenewalConfigurationController.prototype, 'removeTemplate'), controllerHandler(RenewalConfigurationController.prototype, 'removeNotificationRule')]) {
      expect(Reflect.getMetadata(REQUIRED_ROLES_KEY, handler)).toEqual(['ADMIN']);
    }
  });

  it('deletes an unused reminder rule with an audit event in the transaction', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      reminderRule: { findUnique: jest.fn(() => Promise.resolve({ id: 'r' })), delete: jest.fn() },
      communicationOutbox: { updateMany: jest.fn(() => Promise.resolve({ count: 0 })) },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, audit as never, {} as never);
    await expect(service.removeReminderRule('r', { actorId: 'admin' })).resolves.toEqual({ id: 'r', deleted: true });
    expect(tx.reminderRule.delete).toHaveBeenCalledWith({ where: { id: 'r' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'renewal.reminder_rule.deleted' }), tx);
  });

  it('detaches notification history and disables rules when their template is deleted', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([{ id: 'sent', status: 'DELIVERED' }])),
      notificationRule: { findUnique: jest.fn(() => Promise.resolve({ id: 'n' })), delete: jest.fn() },
      renewalTemplate: { findUnique: jest.fn(() => Promise.resolve({ id: 't' })), delete: jest.fn() },
      reminderRule: { updateMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      communicationOutbox: { updateMany: jest.fn(() => Promise.resolve({ count: 1 })) },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, audit as never, {} as never);
    await expect(service.removeNotificationRule('n', { actorId: 'admin' })).resolves.toEqual({ id: 'n', deleted: true });
    expect(tx.communicationOutbox.updateMany).toHaveBeenCalledWith({
      where: { notificationRuleId: 'n' }, data: { notificationRuleId: null },
    });
    expect(tx.communicationOutbox.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ notificationRuleId: 'n', status: 'QUEUED', smtpUncertain: false }) as unknown,
      data: expect.objectContaining({ status: 'CANCELLED' }) as unknown,
    }));
    await expect(service.removeTemplate('t', { actorId: 'admin' })).resolves.toEqual({ id: 't', deleted: true });
    expect(tx.reminderRule.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['sent'] }, templateId: 't' }, data: { templateId: null, enabled: false } });
    expect(tx.notificationRule.delete).toHaveBeenCalledWith({ where: { id: 'n' } });
    expect(tx.renewalTemplate.delete).toHaveBeenCalledWith({ where: { id: 't' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'renewal.notification_rule.deleted' }), tx);
  });

  it('returns not found for a missing rule', async () => {
    const tx = { $queryRaw: jest.fn(() => Promise.resolve([])), reminderRule: { findUnique: jest.fn(() => Promise.resolve(null)), delete: jest.fn() } };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, {} as never, {} as never);
    await expect(service.removeReminderRule('missing', { actorId: 'admin' })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.reminderRule.delete).not.toHaveBeenCalled();
  });
  it('does not remove a rule during an active send attempt', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([{ id: 'sending', status: 'PROCESSING' }])),
      reminderRule: { findUnique: jest.fn(() => Promise.resolve({ id: 'r' })), delete: jest.fn() },
      communicationOutbox: { updateMany: jest.fn() },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, audit as never, {} as never);
    await expect(service.removeReminderRule('r', { actorId: 'admin' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.reminderRule.delete).not.toHaveBeenCalled();
    expect(tx.communicationOutbox.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

// Read the original decorated function without extracting an unbound method.
function controllerHandler(prototype: object, name: string): object {
  const handler: unknown = Object.getOwnPropertyDescriptor(prototype, name)?.value;
  if (typeof handler !== 'function') throw new Error('Missing controller handler: ' + name);
  return handler;
}
