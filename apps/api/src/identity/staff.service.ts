import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { hash, verify } from 'argon2';
import type { AuthenticatedUser } from '@cp/shared';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { ActorType } from '../generated/prisma/enums';
import { AuditService } from '../audit/audit.service';
import { SecretEncryptionService } from '../security/secret-encryption.service';
import { readVerifiedAccessContext } from './verified-access-context';
import { isCurrentSession } from './session-policy';
import { MfaService } from './mfa.service';
import { newTotpSecret, recoveryCodes, recoveryDigest, totpStep } from './totp';
import type { ChangePasswordDto, ConfirmMfaDto, CreateStaffDto, ReauthenticateDto, StaffActiveDto } from './staff.dto';

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService,
    private readonly encryption: SecretEncryptionService, private readonly mfa: MfaService) {}

  list() {
    return this.prisma.user.findMany({
      select: { id: true, email: true, displayName: true, active: true, mfaEnabled: true, passwordChangeRequired: true,
        roles: { select: { role: { select: { code: true } } } } },
      orderBy: [{ active: 'desc' }, { email: 'asc' }],
    });
  }

  private async authorize(tx: Prisma.TransactionClient, principal: AuthenticatedUser, input: ReauthenticateDto) {
    const context = readVerifiedAccessContext(principal);
    if (!context) throw new ForbiddenException('Sign in again.');
    // Serializes administration operations, including last-admin checks.
    await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${principal.id} FOR UPDATE`;
    const actor = await tx.user.findUnique({ where: { id: principal.id }, include: { roles: { include: { role: true } } } });
    await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${context.sessionId} FOR UPDATE`;
    const session = await tx.authSession.findUnique({ where: { id: context.sessionId } });
    if (!actor?.active || (actor.lockedUntil && actor.lockedUntil > new Date()) || actor.passwordChangeRequired || !actor.roles.some(r => r.role.code === 'ADMIN') ||
      !session || !isCurrentSession(session, actor.id, Date.now()) || context.accessExpiresAt <= Date.now()) {
      throw new ForbiddenException('Sign in again.');
    }
    if (!(await verify(actor.passwordHash, input.currentPassword))) throw new ForbiddenException('Reauthentication failed.');
    if (actor.mfaEnabled && !(await this.mfa.consume(tx, actor.id, input.mfaCode))) throw new ForbiddenException('Reauthentication failed.');
    return actor;
  }

  private async target(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
    const target = await tx.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException('Account not found.');
    return target;
  }

  private async revoke(tx: Prisma.TransactionClient, id: string) {
    await tx.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async event(tx: Prisma.TransactionClient, actorId: string, id: string, eventKey: string, metadata?: Record<string, unknown>) {
    await this.audit.record({ actorType: ActorType.USER, actorId, subjectType: 'User', subjectId: id, eventKey, metadata }, tx);
  }

  async create(principal: AuthenticatedUser, input: CreateStaffDto) {
    const displayName = input.displayName.trim();
    if (!displayName) throw new BadRequestException('Display name is required.');
    const email = input.email.trim().toLowerCase();
    const temporaryPassword = randomBytes(24).toString('base64url');
    const passwordHash = await hash(temporaryPassword);
    try {
      return await this.prisma.$transaction(async tx => {
        const actor = await this.authorize(tx, principal, input);
        const role = await tx.role.findUnique({ where: { code: 'ADMIN' } });
        if (!role) throw new ConflictException('ADMIN role is unavailable.');
        const user = await tx.user.create({ data: { email, displayName, passwordHash, passwordChangeRequired: true,
          roles: { create: { roleId: role.id } } }, select: { id: true, email: true } });
        await this.event(tx, actor.id, user.id, 'identity.staff_created');
        return { ...user, temporaryPassword };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Email already exists.');
      throw error;
    }
  }

  setActive(principal: AuthenticatedUser, id: string, input: StaffActiveDto) {
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      if (actor.id === id) throw new BadRequestException('You cannot disable or activate your own account.');
      const target = await this.target(tx, id);
      if (!input.active && target.active) {
        const count = await tx.user.count({ where: { active: true, roles: { some: { role: { code: 'ADMIN' } } } } });
        const targetAdmin = await tx.userRole.count({ where: { userId: id, role: { code: 'ADMIN' } } });
        if (targetAdmin && count <= 1) throw new ConflictException('At least one active administrator is required.');
      }
      await tx.user.update({ where: { id }, data: { active: input.active } });
      await this.revoke(tx, id);
      await this.event(tx, actor.id, id, 'identity.staff_active_changed', { active: input.active });
      return { id, active: input.active };
    });
  }

  // Physical deletion of a staff account; preserve existing activity attribution.
  remove(principal: AuthenticatedUser, id: string, input: ReauthenticateDto) {
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      if (actor.id === id) throw new BadRequestException('You cannot delete your own account.');
      const target = await this.target(tx, id);
      if (target.active) {
        const count = await tx.user.count({ where: { active: true, roles: { some: { role: { code: 'ADMIN' } } } } });
        const targetAdmin = await tx.userRole.count({ where: { userId: id, role: { code: 'ADMIN' } } });
        if (targetAdmin && count <= 1) throw new ConflictException('At least one active administrator is required.');
      }
      // Existing records keep their immutable actor IDs. Serialize with send leases;
      // pending safe work is cancelled, never silently reassigned to another operator.
      const replies = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status FROM operator_reply_outbox WHERE actor_id = ${id} FOR UPDATE`;
      const reminders = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status FROM communication_outbox WHERE manual_approved_by = ${id} FOR UPDATE`;
      if ([...replies, ...reminders].some(row => row.status === 'PROCESSING')) {
        throw new ConflictException('This account has an active sending attempt. Retry after it finishes.');
      }
      const safeQueued = { status: 'QUEUED' as const, smtpUncertain: false,
        OR: [{ attempts: 0 }, { smtpRetrySafe: true }] };
      const cancelledReply = await tx.operatorReplyOutbox.updateMany({ where: { actorId: id, ...safeQueued },
        data: { status: 'CANCELLED', smtpRetrySafe: false, nextAttemptAt: null, lastError: 'Authorizing account deleted.' } });
      const cancelledReminder = await tx.communicationOutbox.updateMany({ where: { manualApprovedBy: id, ...safeQueued },
        data: { status: 'CANCELLED', smtpRetrySafe: false, nextAttemptAt: null, lastError: 'Authorizing account deleted.' } });
      // UserRole, AuthSession and UserMfaMethod cascade; assigned renewal cases become unassigned.
      await tx.user.delete({ where: { id } });
      await this.event(tx, actor.id, id, 'identity.staff_deleted', { email: target.email, displayName: target.displayName, active: target.active, cancelledReplies: cancelledReply.count, cancelledReminders: cancelledReminder.count });
      return { id, deleted: true };
    });
  }

  async reset(principal: AuthenticatedUser, id: string, input: ReauthenticateDto) {
    const temporaryPassword = randomBytes(24).toString('base64url');
    const passwordHash = await hash(temporaryPassword);
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      if (actor.id === id) throw new BadRequestException('Use Change password for your own account.');
      await this.target(tx, id);
      await tx.userMfaMethod.deleteMany({ where: { userId: id } });
      await tx.user.update({ where: { id }, data: { passwordHash, passwordChangeRequired: true, mfaEnabled: false, failedAttempts: 0, lockedUntil: null } });
      await this.revoke(tx, id);
      await this.event(tx, actor.id, id, 'identity.staff_credentials_reset');
      return { id, temporaryPassword };
    });
  }

  async changePassword(principal: AuthenticatedUser, input: ChangePasswordDto) {
    if (input.newPassword === input.currentPassword) throw new BadRequestException('Choose a different password.');
    const passwordHash = await hash(input.newPassword);
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      await tx.user.update({ where: { id: actor.id }, data: { passwordHash, failedAttempts: 0, lockedUntil: null } });
      await this.revoke(tx, actor.id);
      await this.event(tx, actor.id, actor.id, 'identity.password_changed');
      return { reauthenticate: true };
    });
  }

  startMfa(principal: AuthenticatedUser, input: ReauthenticateDto) {
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      if (actor.mfaEnabled) throw new ConflictException('Authenticator already enabled.');
      const secret = newTotpSecret();
      await tx.userMfaMethod.deleteMany({ where: { userId: actor.id, verifiedAt: null } });
      await tx.userMfaMethod.create({ data: { userId: actor.id, type: 'TOTP', secretCiphertext: this.encryption.encrypt(secret) } });
      await this.event(tx, actor.id, actor.id, 'identity.mfa_enrollment_started');
      return { secret, account: actor.email, issuer: 'NUSRV CRM', expiresInSeconds: 600 };
    });
  }

  confirmMfa(principal: AuthenticatedUser, input: ConfirmMfaDto) {
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      if (actor.mfaEnabled) throw new ConflictException('Authenticator already enabled.');
      const method = await tx.userMfaMethod.findFirst({ where: { userId: actor.id, type: 'TOTP', verifiedAt: null,
        createdAt: { gte: new Date(Date.now() - 600000) } }, orderBy: { createdAt: 'desc' } });
      if (!method?.secretCiphertext) throw new BadRequestException('Start enrollment again.');
      const step = totpStep(this.encryption.decrypt<string>(method.secretCiphertext), input.enrollmentCode, null);
      if (step === null) throw new BadRequestException('Invalid authenticator code.');
      const codes = recoveryCodes();
      await tx.userMfaMethod.update({ where: { id: method.id }, data: { verifiedAt: new Date(), lastUsedStep: step, credentialData: { recoveryHashes: codes.map(recoveryDigest) } } });
      await tx.user.update({ where: { id: actor.id }, data: { mfaEnabled: true } });
      await this.revoke(tx, actor.id);
      await this.event(tx, actor.id, actor.id, 'identity.mfa_enabled');
      return { recoveryCodes: codes, reauthenticate: true };
    });
  }

  disableMfa(principal: AuthenticatedUser, input: ReauthenticateDto) {
    return this.prisma.$transaction(async tx => {
      const actor = await this.authorize(tx, principal, input);
      await tx.userMfaMethod.deleteMany({ where: { userId: actor.id } });
      await tx.user.update({ where: { id: actor.id }, data: { mfaEnabled: false } });
      await this.revoke(tx, actor.id);
      await this.event(tx, actor.id, actor.id, 'identity.mfa_disabled');
      return { reauthenticate: true };
    });
  }
}
