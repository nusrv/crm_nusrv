import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedRequest } from './auth-user';
import { AuthRateLimitService } from './auth-rate-limit.service';

const ip = (req: Request) => req.ip || req.socket.remoteAddress || 'unknown';

@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  constructor(private readonly limits: AuthRateLimitService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    await this.limits.check('login-ip', ip(req), 100, 5 * 60_000);
    const email = (req.body as { email?: unknown } | undefined)?.email;
    if (typeof email === 'string' && email.length <= 254) await this.limits.check('login-account', email.trim().toLowerCase(), 20, 15 * 60_000);
    return true;
  }
}

@Injectable()
export class IdentityMutationRateGuard implements CanActivate {
  constructor(private readonly limits: AuthRateLimitService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    await this.limits.check('identity-ip', ip(req), 100, 5 * 60_000);
    if (req.user?.id) await this.limits.check('identity-actor', req.user.id, 20, 10 * 60_000);
    return true;
  }
}
