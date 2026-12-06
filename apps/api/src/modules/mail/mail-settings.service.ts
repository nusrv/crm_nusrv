import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import { ActorType, HealthStatus } from '../../generated/prisma/enums';
import type { MailConfiguration, Prisma } from '../../generated/prisma/client';
import { SecretEncryptionService } from '../../security/secret-encryption.service';
import type { CreateMailSettingsDto, UpdateMailSettingsDto } from './mail-settings.dto';
import { isMicrosoftOAuth2Credentials } from './microsoft-oauth-credentials';
import type { ImapCredentials } from './imap-credentials';
import type { SmtpCredentials } from './smtp-credentials';
import { ImapMailboxReaderFactory } from './imap-mailbox-reader-factory';
import { MailHealthService } from './mail-health.service';
import { MailImapHealthService } from './mail-imap-health.service';
import { SmtpMailTransport } from './smtp-mail-transport';
import { conflictingMailbox, sameMailboxIdentity, type MailboxIdentity } from './mailbox-issuer-policy';

export type MailAuthModeInput =
  | { authMode: 'BASIC'; password: string }
  | { authMode: 'MICROSOFT_OAUTH2'; tenantId: string; clientId: string; clientSecret: string };

function parseScope(scope: string): { scopeKey: string; billingEntityId: string | null } {
  if (scope === 'GLOBAL') return { scopeKey: 'GLOBAL', billingEntityId: null };
  const match = /^BILLING_ENTITY:([A-Za-z0-9-]+)$/.exec(scope);
  if (!match) throw new BadRequestException('scope must be exactly "GLOBAL" or "BILLING_ENTITY:<id>".');
  return { scopeKey: scope, billingEntityId: match[1]! };
}

function buildCredentialsFromCreateDto(dto: CreateMailSettingsDto): MailAuthModeInput {
  if (dto.authMode === 'MICROSOFT_OAUTH2') {
    if (!dto.tenantId || !dto.clientId || !dto.clientSecret) {
      throw new BadRequestException('tenantId, clientId, and clientSecret are all required for MICROSOFT_OAUTH2.');
    }
    return { authMode: 'MICROSOFT_OAUTH2', tenantId: dto.tenantId, clientId: dto.clientId, clientSecret: dto.clientSecret };
  }
  if (!dto.password) {
    throw new BadRequestException('password is required for BASIC.');
  }
  return { authMode: 'BASIC', password: dto.password };
}

/** Serialized, browser-safe view of one MailConfiguration row — never includes a ciphertext,
 * password, or client secret. `authMode`/`credentialsConfigured` are derived by decrypting the
 * stored envelope ONLY long enough to read the non-secret `authMode` discriminant, immediately
 * discarding the rest — mirrors TechnicalConnectionsService's own configured/not-configured pattern. */
export interface SerializedMailSettings {
  id: string;
  scope: string;
  billingEntityId: string | null;
  label: string;
  environment: string;
  enabled: boolean;
  mailboxAddress: string;
  fromName: string;
  fromAddress: string;
  authMode: 'BASIC' | 'MICROSOFT_OAUTH2' | null;
  credentialsConfigured: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  inboundSyncEnabled: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  outboundSendEnabled: boolean;
  outboundSendCutoverAt: Date | null;
  lastHealthStatus: string;
  lastHealthCheckedAt: Date | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class MailSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: SecretEncryptionService,
    private readonly audit: AuditService,
    private readonly imapReaderFactory: ImapMailboxReaderFactory,
    private readonly smtpTransport: SmtpMailTransport,
    private readonly mailHealth: MailHealthService,
    private readonly imapHealth: MailImapHealthService,
  ) {}

  async list(): Promise<SerializedMailSettings[]> {
    const rows = await this.prisma.mailConfiguration.findMany({ orderBy: { scopeKey: 'asc' } });
    return rows.map((row) => this.serialize(row));
  }

  async findOne(id: string): Promise<SerializedMailSettings> {
    const row = await this.prisma.mailConfiguration.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Mail configuration not found.');
    return this.serialize(row);
  }

  async create(dto: CreateMailSettingsDto, context: MutationContext): Promise<SerializedMailSettings> {
    const { scopeKey, billingEntityId } = parseScope(dto.scope);
    const credentials = buildCredentialsFromCreateDto(dto);
    const ciphertext = this.encryption.encrypt(credentials);
    const fromAddress = dto.fromAddress?.trim() || dto.mailboxAddress;

    const data: Prisma.MailConfigurationUncheckedCreateInput = {
      scopeKey,
      billingEntityId,
      label: dto.label,
      environment: dto.environment,
      enabled: dto.enabled,
      smtpHost: dto.smtpHost,
      smtpPort: dto.smtpPort,
      smtpSecure: dto.smtpSecure,
      smtpUsername: dto.mailboxAddress,
      smtpCredentialsCiphertext: ciphertext,
      imapHost: dto.imapHost,
      imapPort: dto.imapPort,
      imapSecure: dto.imapSecure,
      imapUsername: dto.mailboxAddress,
      imapCredentialsCiphertext: ciphertext,
      inboundSyncEnabled: dto.inboundSyncEnabled,
      outboundSendEnabled: dto.outboundSendEnabled,
      outboundSendCutoverAt: dto.enabled && dto.outboundSendEnabled ? new Date() : null,
      fromAddress,
      fromName: dto.fromName,
    };

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
        if (billingEntityId && !(await tx.billingEntity.findFirst({ where: { id: billingEntityId, active: true }, select: { id: true } }))) throw new BadRequestException('Select an active billing entity.');
        const record = await tx.mailConfiguration.create({ data });
        await this.requireUniqueMailbox(tx, record);
        const safe = this.serialize(record);
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'settings.mail.created',
            subjectType: 'MailConfiguration',
            subjectId: record.id,
            newState: safe,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return safe;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async update(id: string, dto: UpdateMailSettingsDto, context: MutationContext): Promise<SerializedMailSettings> {
    const existing = await this.prisma.mailConfiguration.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Mail configuration not found.');
    const oldState = this.serialize(existing);

    const credentialInputCount = [dto.password, dto.tenantId, dto.clientId, dto.clientSecret].filter((v) => v !== undefined).length;
    if (credentialInputCount > 0 && dto.clearCredentials) {
      throw new BadRequestException('Provide new credentials or clear them, not both.');
    }

    let ciphertextUpdate: { smtpCredentialsCiphertext: string | null; imapCredentialsCiphertext: string | null } | undefined;
    let credentialsChanged = false;
    if (dto.clearCredentials) {
      ciphertextUpdate = { smtpCredentialsCiphertext: null, imapCredentialsCiphertext: null };
      credentialsChanged = true;
    } else {
      const nextAuthMode = dto.authMode ?? this.currentAuthMode(existing);
      const newCredentials = this.buildCredentialsFromUpdateDto(dto, nextAuthMode, existing);
      if (newCredentials) {
        const ciphertext = this.encryption.encrypt(newCredentials);
        ciphertextUpdate = { smtpCredentialsCiphertext: ciphertext, imapCredentialsCiphertext: ciphertext };
        credentialsChanged = true;
      }
    }

    // Server-owned activation watermark. An ordinary edit must never silently arm an
    // existing ON mailbox with a missing watermark, or move an established boundary.
    // Disabling either switch clears it; explicitly re-enabling sets a fresh boundary.
    const wasActive = existing.enabled && existing.outboundSendEnabled;
    const nextActive = (dto.enabled ?? existing.enabled) &&
      (dto.outboundSendEnabled ?? existing.outboundSendEnabled);
    const activationWatermark = !nextActive
      ? null
      : !wasActive ? new Date() : undefined;

    const data: Prisma.MailConfigurationUncheckedUpdateInput = {
      label: dto.label,
      environment: dto.environment,
      enabled: dto.enabled,
      smtpHost: dto.smtpHost,
      smtpPort: dto.smtpPort,
      smtpSecure: dto.smtpSecure,
      smtpUsername: dto.mailboxAddress,
      imapHost: dto.imapHost,
      imapPort: dto.imapPort,
      imapSecure: dto.imapSecure,
      imapUsername: dto.mailboxAddress,
      inboundSyncEnabled: dto.inboundSyncEnabled,
      outboundSendEnabled: dto.outboundSendEnabled,
      outboundSendCutoverAt: activationWatermark,
      fromAddress: dto.fromAddress,
      fromName: dto.fromName,
      ...ciphertextUpdate,
    };

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
        const record = await tx.mailConfiguration.update({
          where: {
            id,
            enabled: existing.enabled,
            outboundSendEnabled: existing.outboundSendEnabled,
            outboundSendCutoverAt: existing.outboundSendCutoverAt,
            updatedAt: existing.updatedAt,
          },
          data,
        });
        if (!sameMailboxIdentity(existing, record)) {
          const used = existing.lastSyncUidValidity !== null || existing.lastSyncUid !== null ||
            Boolean(await tx.communicationThread.findFirst({ where: { mailConfigurationId: id }, select: { id: true } })) ||
            Boolean(await tx.emailMessage.findFirst({ where: { mailConfigurationId: id }, select: { id: true } })) ||
            Boolean(await tx.mailEvidenceFolderCheckpoint.findFirst({ where: { mailConfigurationId: id }, select: { id: true } })) ||
            Boolean(await tx.mailDsnReview.findFirst({ where: { mailConfigurationId: id }, select: { id: true } }));
          if (used) throw new ConflictException('This mailbox identity has history or a cursor baseline. It cannot be replaced in place; preserve its identity and contact the administrator for a reviewed migration.');
          if (existing.enabled && (existing.inboundSyncEnabled || existing.outboundSendEnabled) || record.enabled && (record.inboundSyncEnabled || record.outboundSendEnabled)) {
            throw new ConflictException('Disable both send and sync before changing a mailbox identity, then activate explicitly.');
          }
        }
        await this.requireUniqueMailbox(tx, record);
        const safe = this.serialize(record);
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'settings.mail.updated',
            subjectType: 'MailConfiguration',
            subjectId: record.id,
            oldState,
            newState: safe,
            metadata: { credentialsChanged, authModeChanged: dto.authMode !== undefined && dto.authMode !== this.currentAuthMode(existing) },
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return safe;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async remove(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
        const record = await tx.mailConfiguration.findUnique({
          where: { id },
          select: {
            id: true, label: true, billingEntityId: true, scopeKey: true, enabled: true,
            inboundSyncEnabled: true, outboundSendEnabled: true, lastSyncUidValidity: true, lastSyncUid: true,
            lastSyncedAt: true,
            _count: { select: { threads: true, emailMessages: true, operatorReplyOutbox: true,
              evidenceFolderCheckpoints: true, providerEvidenceBindings: true, dsnFollowUps: true, dsnReviews: true } },
          },
        });
        if (!record) throw new NotFoundException('Mail configuration not found.');
        if (record.enabled && (record.inboundSyncEnabled || record.outboundSendEnabled)) {
          throw new ConflictException('Turn off sending and synchronization before deleting this mailbox configuration.');
        }
        if (record.lastSyncUidValidity !== null || record.lastSyncUid !== null || record.lastSyncedAt !== null ||
            Object.values(record._count).some(count => count > 0)) {
          throw new ConflictException('This mailbox contains message history or synchronization evidence. Keep it disabled to preserve that history.');
        }
        const health = await tx.integrationHealthEvent.deleteMany({ where: { mailConfigurationId: id } });
        // Even legacy callers must not route this issuer through GLOBAL after deletion.
        if (record.billingEntityId) await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'settings.mail.issuer_override_deleted',
          subjectType: 'MailIssuerScope', subjectId: record.billingEntityId,
          metadata: { deletedMailboxId: id }, newState: { dedicatedMailboxRequired: true }, ipAddress: context.ipAddress,
        }, tx);
        await tx.mailConfiguration.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'settings.mail.deleted',
          subjectType: 'MailConfiguration', subjectId: id,
          oldState: { id, label: record.label, scope: record.scopeKey }, newState: { deleted: true },
          metadata: { healthRecordsDeleted: health.count }, ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  /**
   * Phase 3.1 §F — explicit ADMIN action only. Opens a REAL IMAP connection (decrypting
   * credentials, obtaining a Microsoft OAuth2 token via the same MicrosoftOAuthTokenProvider the
   * production reader uses, where applicable) and reads only mailbox METADATA
   * (getMailboxState — UIDVALIDITY/UIDNEXT) via a fresh ImapMailboxReader instance this method
   * constructs and closes itself. Structurally cannot advance any production sync cursor or create
   * an EmailMessage: those are written exclusively by MailInboundIngestService, which this method
   * never calls, and this reader instance is never handed to it.
   */
  async testImap(id: string): Promise<{ success: boolean; timestamp: Date; message: string }> {
    const config = await this.prisma.mailConfiguration.findUnique({ where: { id } });
    if (!config) throw new NotFoundException('Mail configuration not found.');

    const reader = this.imapReaderFactory.createReader(config);
    const timestamp = new Date();
    try {
      await reader.getMailboxState(config.imapFolder);
      await this.imapHealth.record(id, HealthStatus.HEALTHY, 'Manual IMAP connection test succeeded.');
      return { success: true, timestamp, message: 'IMAP connection succeeded.' };
    } catch (error) {
      const sanitized = this.sanitizeError(error);
      await this.imapHealth.record(id, HealthStatus.UNAVAILABLE, `Manual IMAP connection test failed: ${sanitized}`);
      return { success: false, timestamp, message: sanitized };
    } finally {
      await reader.close();
    }
  }

  /**
   * Phase 3.1 §G — explicit ADMIN action only, NEVER "send a customer email." Uses nodemailer's
   * `verify()` through SmtpMailTransport's own auth-resolution logic (never duplicated here), which
   * authenticates the SMTP connection (including obtaining a Microsoft OAuth2 token where
   * applicable) without transmitting any message. No CommunicationOutbox/OperatorReplyOutbox/
   * EmailMessage row is read or written by this method.
   */
  async testSmtp(id: string): Promise<{ success: boolean; timestamp: Date; message: string }> {
    const config = await this.prisma.mailConfiguration.findUnique({ where: { id } });
    if (!config) throw new NotFoundException('Mail configuration not found.');

    const timestamp = new Date();
    try {
      await this.smtpTransport.verify(config);
      await this.mailHealth.record(id, HealthStatus.HEALTHY, 'Manual SMTP connection test succeeded.');
      return { success: true, timestamp, message: 'SMTP connection succeeded.' };
    } catch (error) {
      const sanitized = this.sanitizeError(error);
      await this.mailHealth.record(id, HealthStatus.UNAVAILABLE, `Manual SMTP connection test failed: ${sanitized}`);
      return { success: false, timestamp, message: sanitized };
    }
  }

  private async requireUniqueMailbox(tx: Prisma.TransactionClient, candidate: MailboxIdentity) {
    const rows = await tx.mailConfiguration.findMany({ where: { enabled: true }, select: { id: true, billingEntityId: true, enabled: true, inboundSyncEnabled: true, outboundSendEnabled: true, smtpUsername: true, imapUsername: true, fromAddress: true } });
    if (conflictingMailbox(candidate, rows)) throw new ConflictException('Mailbox or From address already belongs to another operational configuration. Disable the conflicting configuration before activation.');
  }

  private currentAuthMode(existing: MailConfiguration): 'BASIC' | 'MICROSOFT_OAUTH2' {
    if (!existing.smtpCredentialsCiphertext) return 'BASIC';
    const decrypted = this.encryption.decrypt<SmtpCredentials>(existing.smtpCredentialsCiphertext);
    return isMicrosoftOAuth2Credentials(decrypted) ? 'MICROSOFT_OAUTH2' : 'BASIC';
  }

  /** Returns undefined when no new credential material was supplied at all (blank on update means
   * KEEP the existing stored secret — never re-encrypts the existing envelope unnecessarily). */
  private buildCredentialsFromUpdateDto(
    dto: UpdateMailSettingsDto,
    authMode: 'BASIC' | 'MICROSOFT_OAUTH2',
    existing: MailConfiguration,
  ): MailAuthModeInput | undefined {
    if (authMode === 'MICROSOFT_OAUTH2') {
      if (dto.tenantId === undefined && dto.clientId === undefined && dto.clientSecret === undefined) {
        if (dto.authMode === 'MICROSOFT_OAUTH2' && this.currentAuthMode(existing) !== 'MICROSOFT_OAUTH2') {
          throw new BadRequestException('tenantId, clientId, and clientSecret are all required when switching to MICROSOFT_OAUTH2.');
        }
        return undefined;
      }
      const current =
        this.currentAuthMode(existing) === 'MICROSOFT_OAUTH2' && existing.smtpCredentialsCiphertext
          ? (this.encryption.decrypt<SmtpCredentials>(existing.smtpCredentialsCiphertext) as Extract<SmtpCredentials, { authMode: 'MICROSOFT_OAUTH2' }>)
          : undefined;
      const tenantId = dto.tenantId ?? current?.tenantId;
      const clientId = dto.clientId ?? current?.clientId;
      const clientSecret = dto.clientSecret ?? current?.clientSecret;
      if (!tenantId || !clientId || !clientSecret) {
        throw new BadRequestException('tenantId, clientId, and clientSecret are all required for MICROSOFT_OAUTH2.');
      }
      return { authMode: 'MICROSOFT_OAUTH2', tenantId, clientId, clientSecret };
    }
    if (dto.password === undefined) {
      if (dto.authMode === 'BASIC' && this.currentAuthMode(existing) !== 'BASIC') {
        throw new BadRequestException('password is required when switching to BASIC.');
      }
      return undefined;
    }
    return { authMode: 'BASIC', password: dto.password };
  }

  private serialize(row: MailConfiguration): SerializedMailSettings {
    let authMode: 'BASIC' | 'MICROSOFT_OAUTH2' | null = null;
    if (row.smtpCredentialsCiphertext) {
      const decrypted = this.encryption.decrypt<SmtpCredentials | ImapCredentials>(row.smtpCredentialsCiphertext);
      authMode = isMicrosoftOAuth2Credentials(decrypted) ? 'MICROSOFT_OAUTH2' : 'BASIC';
    }
    return {
      id: row.id,
      scope: row.scopeKey,
      billingEntityId: row.billingEntityId,
      label: row.label,
      environment: row.environment,
      enabled: row.enabled,
      mailboxAddress: row.smtpUsername,
      fromName: row.fromName,
      fromAddress: row.fromAddress,
      authMode,
      credentialsConfigured: Boolean(row.smtpCredentialsCiphertext),
      imapHost: row.imapHost,
      imapPort: row.imapPort,
      imapSecure: row.imapSecure,
      inboundSyncEnabled: row.inboundSyncEnabled,
      smtpHost: row.smtpHost,
      smtpPort: row.smtpPort,
      smtpSecure: row.smtpSecure,
      outboundSendEnabled: row.outboundSendEnabled,
      outboundSendCutoverAt: row.outboundSendCutoverAt,
      lastHealthStatus: row.lastHealthStatus,
      lastHealthCheckedAt: row.lastHealthCheckedAt,
      lastSyncedAt: row.lastSyncedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /** Never returns a raw exception: strips anything resembling a base64 credential fragment and
   * caps length, mirroring MailOutboundService.sanitizeError()'s exact same discipline. */
  private sanitizeError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.replace(/[A-Za-z0-9+/]{40,}={0,2}/g, '[REDACTED]').slice(0, 500);
  }
}
