import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AuthenticatedUser, RoleCode } from '@cp/shared';
import { hash, verify } from 'argon2';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { ActorType } from '../generated/prisma/enums';
import { CaptchaService } from './captcha.service';
import { MfaService } from './mfa.service';
import { Prisma } from '../generated/prisma/client';
import type { LoginDto } from './login.dto';
import { isCurrentSession, MAX_ACCESS_SECONDS, MAX_REFRESH_SECONDS, sessionDeadline, tokenLifetimeSeconds } from './session-policy';

interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

interface RefreshPayload {
  sub: string;
  sid: string;
  type: 'refresh';
  exp: number;
}

export type LoginResult =
  { mfaRequired: true } | { passwordChangeRequired: true; mfaRequired: boolean } | ({ mfaRequired: false; user: AuthenticatedUser } & TokenPair);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly captcha: CaptchaService,
    private readonly audit: AuditService,
    private readonly mfa?: MfaService,
  ) {}

  async login(input: LoginDto, remoteAddress?: string): Promise<LoginResult> {
    const captchaProvider = this.config.getOrThrow<string>('CAPTCHA_PROVIDER');
    if (
      captchaProvider !== 'none' &&
      !(await this.captcha.verify(input.captchaToken, remoteAddress))
    ) {
      throw new UnauthorizedException('Authentication failed.');
    }

    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: { include: { role: true } } },
    });
    const now = new Date();
    if (!user?.active || (user.lockedUntil && user.lockedUntil > now)) {
      throw new UnauthorizedException('Authentication failed.');
    }

    const passwordValid = await verify(user.passwordHash, input.password);
    if (!passwordValid) {
      // Atomic increment at the database level: two concurrent failed attempts must both be
      // counted, not overwrite each other via a stale read -> +1 -> absolute-write race. The
      // lockout decision is then made from the value Prisma returns from that same atomic
      // increment, never from a separately re-read (and potentially stale) value.
      // A password reset/disable concurrent with verification invalidates the old attempt.
      // An expired lock starts a fresh attempt window, with a conditional reset.
      if (user.lockedUntil && user.lockedUntil <= now) {
        await this.prisma.user.updateMany({
          where: { id: user.id, active: true, passwordHash: user.passwordHash, lockedUntil: user.lockedUntil },
          data: { failedAttempts: 0, lockedUntil: null },
        });
      }
      let updated;
      try {
        updated = await this.prisma.user.update({
          where: { id: user.id, active: true, passwordHash: user.passwordHash, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
          data: { failedAttempts: { increment: 1 } },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw new UnauthorizedException('Authentication failed.');
        throw error;
      }
      if (updated.failedAttempts >= 5) {
        // Conditional on CURRENT state, not a plain update(): a concurrent successful login could
        // have reset failedAttempts to 0 between our increment above and this write. Requiring
        // failedAttempts still be >= 5 at write time means that reset wins — this stale threshold
        // observation cannot re-lock an account a newer successful login just cleared. If the
        // condition no longer holds, this simply affects 0 rows; there is nothing to roll back or
        // report, since not locking is exactly the correct outcome in that case.
        await this.prisma.user.updateMany({
          where: { id: user.id, active: true, passwordHash: user.passwordHash, failedAttempts: { gte: 5 }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
          data: { lockedUntil: new Date(Date.now() + 15 * 60 * 1_000) },
        });
      }
      await this.audit.record({
        actorType: ActorType.USER,
        actorId: user.id,
        eventKey: 'identity.login_failed',
        subjectType: 'User',
        subjectId: user.id,
        metadata: { remoteAddress, failedAttempts: updated.failedAttempts },
      });
      throw new UnauthorizedException('Authentication failed.');
    }

    const result = await this.prisma.$transaction(async (tx): Promise<LoginResult | null> => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
      const current = await tx.user.findUnique({ where: { id: user.id }, include: { roles: { include: { role: true } } } });
      if (!current?.active || current.passwordHash !== user.passwordHash || (current.lockedUntil && current.lockedUntil > new Date())) return null;
      if (current.passwordChangeRequired && !input.newPassword) {
        return { passwordChangeRequired: true, mfaRequired: current.mfaEnabled };
      }
      if (current.passwordChangeRequired && input.newPassword === input.password) throw new BadRequestException('Choose a different password.');
      if (current.mfaEnabled && !input.mfaCode) return { mfaRequired: true };
      if (current.mfaEnabled && !(await this.mfa?.consume(tx, current.id, input.mfaCode))) {
        const failed = await tx.user.update({ where: { id: current.id }, data: current.lockedUntil ? { failedAttempts: 1, lockedUntil: null } : { failedAttempts: { increment: 1 } } });
        if (failed.failedAttempts >= 5) await tx.user.update({ where: { id: current.id }, data: { lockedUntil: new Date(Date.now() + 900000) } });
        await this.audit.record({ actorType: ActorType.USER, actorId: current.id, eventKey: 'identity.login_failed', subjectType: 'User', subjectId: current.id, metadata: { remoteAddress, failedAttempts: failed.failedAttempts, stage: 'mfa' } }, tx);
        return null;
      }
      if (current.passwordChangeRequired && input.newPassword) {
        await tx.user.update({ where: { id: current.id }, data: { passwordHash: await hash(input.newPassword), passwordChangeRequired: false, failedAttempts: 0, lockedUntil: null } });
        await tx.authSession.updateMany({ where: { userId: current.id, revokedAt: null }, data: { revokedAt: new Date() } });
        await this.audit.record({ actorType: ActorType.USER, actorId: current.id, eventKey: 'identity.temporary_password_changed', subjectType: 'User', subjectId: current.id }, tx);
      } else {
        await tx.user.update({ where: { id: current.id }, data: { failedAttempts: 0, lockedUntil: null } });
      }
      const authenticatedUser = this.toAuthenticatedUser(current);
      const tokens = await this.issueTokens(authenticatedUser, tx);
      await this.audit.record({ actorType: ActorType.USER, actorId: current.id, eventKey: 'identity.login_succeeded', subjectType: 'User', subjectId: current.id, metadata: { remoteAddress } }, tx);
      return { mfaRequired: false, user: authenticatedUser, ...tokens };
    });
    if (!result) throw new UnauthorizedException('Authentication failed.');
    return result;
  }

  async refresh(refreshToken: string): Promise<{ accessToken: string; user: AuthenticatedUser }> {
    let payload: RefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshPayload>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException('Invalid session.');
    }
    if (!this.isRefreshPayload(payload)) throw new UnauthorizedException('Invalid session.');

    const session = await this.prisma.authSession.findUnique({
      where: { id: payload.sid },
      include: { user: { include: { roles: { include: { role: true } } } } },
    });
    if (
      !session ||
      !isCurrentSession(session, payload.sub, Date.now()) ||
      !(await verify(session.refreshTokenHash, refreshToken))
    ) {
      throw new UnauthorizedException('Invalid session.');
    }

    if (!session.user.active || session.user.passwordChangeRequired) {
      // A disabled user must not be able to mint a new access token, and their refresh session
      // must not remain usable if the account is re-enabled later without a fresh login — revoke
      // it now, the same way logout() revokes a session explicitly.
      await this.prisma.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Invalid session.');
    }

    // Always reload current roles from the join table (already fetched above via `include`) rather
    // than trusting anything embedded in the refresh token itself — a role change since login must
    // be reflected in the next access token.
    const user = this.toAuthenticatedUser(session.user);
    // Any credential issued during a concurrent logout still names the revoked session.
    return { accessToken: await this.signAccessToken(user, session.id, sessionDeadline(session)), user };
  }

  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken) return;
    let payload: RefreshPayload;
    const secret = this.config.getOrThrow<string>('JWT_REFRESH_SECRET');
    try {
      payload = await this.jwt.verifyAsync<RefreshPayload>(refreshToken, {
        secret,
        algorithms: ['HS256'],
        ignoreExpiration: true,
      });
    } catch {
      // Clearing a stale or malformed browser cookie is still a successful logout.
      return;
    }
    if (!this.isRefreshPayload(payload)) return;
    await this.prisma.authSession.updateMany({
      where: { id: payload.sid, userId: payload.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(user: AuthenticatedUser, tx: Prisma.TransactionClient): Promise<TokenPair> {
    const sessionId = randomUUID();
    const refreshLifetime = tokenLifetimeSeconds(
      this.config.getOrThrow<string>('JWT_REFRESH_TTL'), MAX_REFRESH_SECONDS,
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, sid: sessionId, type: 'refresh' },
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshLifetime,
      },
    );
    const decoded = this.jwt.decode<RefreshPayload>(refreshToken);
    const refreshExpiresAt = new Date(decoded.exp * 1_000);
    await tx.authSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: await hash(refreshToken),
        expiresAt: refreshExpiresAt,
      },
    });
    return {
      accessToken: await this.signAccessToken(user, sessionId, refreshExpiresAt.getTime()),
      refreshToken,
      refreshExpiresAt,
    };
  }

  private signAccessToken(user: AuthenticatedUser, sessionId: string, absoluteExpiry: number): Promise<string> {
    const seconds = Math.min(
      tokenLifetimeSeconds(this.config.getOrThrow<string>('JWT_ACCESS_TTL'), MAX_ACCESS_SECONDS),
      Math.floor((absoluteExpiry - Date.now()) / 1000),
    );
    if (seconds < 1) throw new UnauthorizedException('Invalid session.');
    return this.jwt.signAsync(
      {
        sub: user.id,
        sid: sessionId,
        type: 'access',
      },
      {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: seconds,
      },
    );
  }

  private isRefreshPayload(payload: RefreshPayload): boolean {
    return payload?.type === 'refresh' && typeof payload.sid === 'string' && payload.sid.length > 0 &&
      typeof payload.sub === 'string' && payload.sub.length > 0;
  }

  private toAuthenticatedUser(user: {
    id: string;
    email: string;
    displayName: string;
    roles: Array<{ role: { code: string } }>;
  }): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      roles: user.roles.map(({ role }) => role.code as RoleCode),
    };
  }
}
