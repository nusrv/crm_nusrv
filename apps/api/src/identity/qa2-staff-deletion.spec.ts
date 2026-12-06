import { jest } from '@jest/globals';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { hash } from 'argon2';
import type { AuthenticatedUser } from '@cp/shared';
import { StaffService } from './staff.service';
import { attachVerifiedAccessContext } from './verified-access-context';

describe('QA2 staff deletion security', () => {
  async function fixture(history = 0, adminCount = 2) {
    const principal = attachVerifiedAccessContext({ id: 'actor', email: 'actor@example.test', displayName: 'Actor', roles: ['ADMIN'] } as AuthenticatedUser, 'session', Date.now() + 60000);
    const actor = { ...principal, active: true, lockedUntil: null, passwordChangeRequired: false, mfaEnabled: false,
      passwordHash: await hash('fixture-password'), roles: [{ role: { code: 'ADMIN' } }] };
    const target = { id: 'target', email: 'target@example.test', displayName: 'Target', active: true };
    const count = (n = 0) => jest.fn(() => Promise.resolve(n));
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      user: { findUnique: jest.fn(({ where }: { where: { id: string } }) => Promise.resolve(where.id === 'actor' ? actor : target)), count: count(adminCount), delete: jest.fn() },
      authSession: { findUnique: jest.fn(() => Promise.resolve({ userId: 'actor', revokedAt: null, createdAt: new Date(), expiresAt: new Date(Date.now() + 60000) })) },
      userRole: { count: count(1) }, legacyImportBatch: { count: count(history) }, legacyImportRow: { count: count() },
      renewalHold: { count: count() }, classificationReview: { count: count() }, operatorReplyOutbox: { count: count() },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) };
    const service = new StaffService(prisma as never, audit as never, {} as never, {} as never);
    return { principal, tx, audit, service };
  }

  it('removes a different independent account only after reauthentication and audits without credentials', async () => {
    const f = await fixture();
    await expect(f.service.remove(f.principal, 'target', { currentPassword: 'fixture-password' })).resolves.toEqual({ id: 'target', deleted: true });
    expect(f.tx.user.delete).toHaveBeenCalledWith({ where: { id: 'target' } });
    expect(f.audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'identity.staff_deleted', actorId: 'actor', subjectId: 'target' }), f.tx);
    expect(JSON.stringify(f.audit.record.mock.calls)).not.toContain('fixture-password');
  });
  it('rejects own-account deletion and a last-active-ADMIN deletion', async () => {
    const f = await fixture(0, 1);
    await expect(f.service.remove(f.principal, 'actor', { currentPassword: 'fixture-password' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(f.service.remove(f.principal, 'target', { currentPassword: 'fixture-password' })).rejects.toBeInstanceOf(ConflictException);
    expect(f.tx.user.delete).not.toHaveBeenCalled();
  });
  it('retains the actor identity for referenced activity', async () => {
    const f = await fixture(1);
    await expect(f.service.remove(f.principal, 'target', { currentPassword: 'fixture-password' })).rejects.toBeInstanceOf(ConflictException);
    expect(f.tx.user.delete).not.toHaveBeenCalled();
  });
  it('requires a valid current password', async () => {
    const f = await fixture();
    await expect(f.service.remove(f.principal, 'target', { currentPassword: 'wrong-password' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.tx.user.delete).not.toHaveBeenCalled();
  });
});
