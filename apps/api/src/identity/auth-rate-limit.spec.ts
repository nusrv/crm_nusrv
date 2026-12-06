import { jest } from '@jest/globals';
import { HttpException, ServiceUnavailableException, type ExecutionContext } from '@nestjs/common';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { IdentityMutationRateGuard, LoginRateLimitGuard } from './auth-rate-limit.guard';

function context(request: Record<string, unknown>): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('R6 authentication rate limits', () => {
  it('checks both the trusted request IP and normalized account before login', async () => {
    const check = jest.fn(() => Promise.resolve());
    const guard = new LoginRateLimitGuard({ check } as never);
    await expect(guard.canActivate(context({ ip: '192.0.2.1', socket: {}, body: { email: '  Admin@Example.test ' } }))).resolves.toBe(true);
    expect(check.mock.calls).toEqual([
      ['login-ip', '192.0.2.1', 100, 300000],
      ['login-account', 'admin@example.test', 20, 900000],
    ]);
  });

  it('limits staff mutations per address and actor, but leaves reads alone', async () => {
    const check = jest.fn(() => Promise.resolve());
    const guard = new IdentityMutationRateGuard({ check } as never);
    await guard.canActivate(context({ method: 'GET' }));
    expect(check).not.toHaveBeenCalled();
    await guard.canActivate(context({ method: 'POST', ip: '192.0.2.2', socket: {}, user: { id: 'staff-1' } }));
    expect(check.mock.calls).toEqual([
      ['identity-ip', '192.0.2.2', 100, 300000],
      ['identity-actor', 'staff-1', 20, 600000],
    ]);
  });

  // A deliberately isolated Redis port: no live connection or real credentials.
  function harness() {
    const evaluate = jest.fn<(script: string, keys: number, key: string, ttl: string) => Promise<unknown>>();
    const client = { status: 'ready', eval: evaluate };
    const service = Object.create(AuthRateLimitService.prototype) as AuthRateLimitService;
    Object.assign(service, { client });
    return { service, evaluate };
  }

  it('uses a hashed identity, atomic increment/expiry, and rejects above the limit', async () => {
    const { service, evaluate } = harness();
    evaluate.mockResolvedValueOnce(20).mockResolvedValueOnce(21);
    await service.check('login-account', 'admin@example.test', 20, 900000);
    const [script, keys, key, ttl] = evaluate.mock.calls[0]!;
    expect(script).toContain("redis.call('INCR'");
    expect(script).toContain("redis.call('PEXPIRE'");
    expect(keys).toBe(1);
    expect(key).toMatch(/^nusrv-crm:auth:v1:login-account:[0-9a-f]{64}$/);
    expect(key).not.toContain('admin@example.test');
    expect(ttl).toBe('900000');
    try {
      await service.check('login-account', 'admin@example.test', 20, 900000);
      throw new Error('Expected rate limiting');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
    }
  });

  it('fails closed on Redis errors and malformed counter results', async () => {
    const { service, evaluate } = harness();
    evaluate.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null).mockResolvedValueOnce(NaN).mockResolvedValueOnce(0);
    for (let i = 0; i < 4; i += 1) {
      await expect(service.check('login-ip', '192.0.2.1', 100, 300000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    }
  });
});
