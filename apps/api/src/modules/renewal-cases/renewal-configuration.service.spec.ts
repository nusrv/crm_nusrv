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
    for (const handler of [RenewalConfigurationController.prototype.removeReminderRule,
      RenewalConfigurationController.prototype.removeTemplate, RenewalConfigurationController.prototype.removeNotificationRule]) {
      expect(Reflect.getMetadata(REQUIRED_ROLES_KEY, handler)).toEqual(['ADMIN']);
    }
  });

  it('deletes an unused reminder rule with an audit event in the transaction', async () => {
    const tx = {
      reminderRule: { findUnique: jest.fn(() => Promise.resolve({ id: 'r' })), delete: jest.fn() },
      communicationOutbox: { count: jest.fn(() => Promise.resolve(0)) },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, audit as never, {} as never);
    await expect(service.removeReminderRule('r', { actorId: 'admin' })).resolves.toEqual({ id: 'r', deleted: true });
    expect(tx.reminderRule.delete).toHaveBeenCalledWith({ where: { id: 'r' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'renewal.reminder_rule.deleted' }), tx);
  });

  it('preserves notification history and does not delete a referenced template', async () => {
    const tx = {
      notificationRule: { findUnique: jest.fn(() => Promise.resolve({ id: 'n' })), delete: jest.fn() },
      renewalTemplate: { findUnique: jest.fn(() => Promise.resolve({ id: 't' })), delete: jest.fn() },
      reminderRule: { count: jest.fn(() => Promise.resolve(1)) },
      communicationOutbox: { count: jest.fn(() => Promise.resolve(1)) },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, audit as never, {} as never);
    await expect(service.removeNotificationRule('n', { actorId: 'admin' })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.removeTemplate('t', { actorId: 'admin' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.notificationRule.delete).not.toHaveBeenCalled();
    expect(tx.renewalTemplate.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns not found for a missing rule', async () => {
    const tx = { reminderRule: { findUnique: jest.fn(() => Promise.resolve(null)), delete: jest.fn() } };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new RenewalConfigurationService(prisma as never, {} as never, {} as never);
    await expect(service.removeReminderRule('missing', { actorId: 'admin' })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.reminderRule.delete).not.toHaveBeenCalled();
  });
});
