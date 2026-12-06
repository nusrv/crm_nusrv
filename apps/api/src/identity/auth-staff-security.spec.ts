import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { hash } from 'argon2';
import { AuthService } from './auth.service';
import { MfaService } from './mfa.service';
import { recoveryDigest } from './totp';

describe('R6 staff authentication boundaries', () => {
  async function fixture(changes: Record<string, unknown> = {}) {
    const user = { id: 'staff-1', email: 'staff@example.test', displayName: 'Staff', active: true, lockedUntil: null,
      failedAttempts: 0, passwordHash: await hash('fixture-password'), passwordChangeRequired: false, mfaEnabled: false,
      roles: [{ role: { code: 'ADMIN' } }], ...changes };
    const create = jest.fn(() => Promise.resolve({}));
    const update = jest.fn(() => Promise.resolve(user));
    const tx = { $queryRaw: jest.fn(() => Promise.resolve([{ id: user.id }])),
      user: { findUnique: jest.fn(() => Promise.resolve(user)), update },
      authSession: { create, updateMany: jest.fn(() => Promise.resolve({ count: 1 })) } };
    const prisma = { ...tx, $transaction: (fn: (client: typeof tx) => unknown) => Promise.resolve(fn(tx)) };
    const jwt = { signAsync: jest.fn((payload: { type: string }) => Promise.resolve(payload.type === 'refresh' ? 'fixture-refresh' : 'fixture-access')),
      decode: jest.fn(() => ({ exp: Math.floor(Date.now()/1000) + 3600 })) };
    const config = new ConfigService({ CAPTCHA_PROVIDER: 'none', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32),
      JWT_ACCESS_TTL: '15m', JWT_REFRESH_TTL: '24h' });
    const consume = jest.fn(() => Promise.resolve(false));
    const service = new AuthService(prisma as never, jwt as never, config, {} as never, { record: jest.fn(() => Promise.resolve({})) } as never, { consume } as never);
    return { user, create, update, consume, service };
  }
  it('does not issue a session before mandatory password replacement', async () => {
    const f = await fixture({ passwordChangeRequired: true });
    await expect(f.service.login({ email: f.user.email, password: 'fixture-password' })).resolves.toMatchObject({ passwordChangeRequired: true });
    expect(f.create).not.toHaveBeenCalled();
  });
  it('does not issue a session for missing or invalid MFA', async () => {
    const f = await fixture({ mfaEnabled: true });
    await expect(f.service.login({ email: f.user.email, password: 'fixture-password' })).resolves.toEqual({ mfaRequired: true });
    await expect(f.service.login({ email: f.user.email, password: 'fixture-password', mfaCode: '111111' })).rejects.toThrow('Authentication failed');
    expect(f.create).not.toHaveBeenCalled();
  });
  it('consumes a recovery code once and refuses replay', async () => {
    const code = 'a'.repeat(32);
    const method = { id: 'm', secretCiphertext: 'fixture', credentialData: { recoveryHashes: [recoveryDigest(code)] } };
    const update = jest.fn(({ data }: { data: { credentialData: typeof method.credentialData } }) => { method.credentialData = data.credentialData; return Promise.resolve(method); });
    const tx = { userMfaMethod: { findFirst: jest.fn(() => Promise.resolve(method)), update } };
    const service = new MfaService({} as never);
    await expect(service.consume(tx as never, 'staff-1', code)).resolves.toBe(true);
    await expect(service.consume(tx as never, 'staff-1', code)).resolves.toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
