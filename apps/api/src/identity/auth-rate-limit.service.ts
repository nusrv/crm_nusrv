import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { redisConnectionOptions } from '../queue/redis-config';

// Atomic fixed-window counters. No credential values or raw addresses are retained in Redis.
const increment = `local n=redis.call('INCR',KEYS[1]); if n==1 or redis.call('PTTL',KEYS[1])<0 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return n`;

@Injectable()
export class AuthRateLimitService implements OnModuleDestroy {
  private readonly client: Redis;
  private connecting?: Promise<void>;

  constructor(config: ConfigService) {
    this.client = new Redis({ ...redisConnectionOptions(config), lazyConnect: true, enableOfflineQueue: false,
      connectTimeout: 3000, commandTimeout: 3000, maxRetriesPerRequest: 1, retryStrategy: attempt => Math.min(attempt * 250, 2000) });
    this.client.on('error', () => undefined);
  }

  async check(scope: 'login-ip' | 'login-account' | 'identity-ip' | 'identity-actor', value: string, limit: number, windowMs: number) {
    const key = `nusrv-crm:auth:v1:${scope}:${createHash('sha256').update(value).digest('hex')}`;
    let count: unknown;
    try {
      if (this.client.status === 'wait' || this.client.status === 'end') {
        this.connecting ??= this.client.connect().finally(() => { this.connecting = undefined; });
        await this.connecting;
      } else if (this.connecting) await this.connecting;
      count = await this.client.eval(increment, 1, key, String(windowMs));
    } catch {
      // Authentication must not silently lose rate limiting if Redis is unavailable.
      throw new ServiceUnavailableException('Authentication protection temporarily unavailable. Try again later.');
    }
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) throw new ServiceUnavailableException('Authentication protection temporarily unavailable.');
    if (count > limit) throw new HttpException('Too many authentication attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }

  onModuleDestroy() { this.client.disconnect(); }
}
