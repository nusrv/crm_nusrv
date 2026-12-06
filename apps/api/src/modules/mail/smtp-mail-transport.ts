import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { SecretEncryptionService } from '../../security/secret-encryption.service';
import type { MailConfiguration } from '../../generated/prisma/client';
import { isMicrosoftOAuth2Credentials } from './microsoft-oauth-credentials';
import { MicrosoftOAuthTokenProvider } from './microsoft-oauth-token-provider';
import {
  SMTP_CONNECTION_TIMEOUT_MS,
  SMTP_GREETING_TIMEOUT_MS,
  SMTP_SOCKET_TIMEOUT_MS,
} from './mail-timing.constants';
import type { MailTransport, PreparedOutboundMessage } from './mail-transport';
import type { SmtpCredentials } from './smtp-credentials';
import { SmtpNotStartedError, smtpAcceptance, type MailAcceptance } from './smtp-attempt-policy';

/**
 * Real SMTP delivery via nodemailer (the one dependency added for Slice B — see package.json).
 * Credentials are decrypted here, lazily, immediately before use, and never cached or logged —
 * MockMailTransport never reaches this code path at all. The caller (MailOutboundService) is
 * solely responsible for deciding whether this transport is even allowed to run
 * (MAIL_SEND_ENABLED, environment guard, cutover); this class performs no eligibility checks of
 * its own and unconditionally attempts to send whatever it is given.
 *
 * Supports two decrypted-credential shapes (see smtp-credentials.ts): BASIC (unchanged — a plain
 * password) and MICROSOFT_OAUTH2 (a Microsoft Entra app-only access token resolved via
 * MicrosoftOAuthTokenProvider immediately before each send, never a password). Every existing
 * BASIC-configured MailConfiguration keeps behaving exactly as before this feature was added.
 *
 * Timeouts are explicit, never nodemailer's undocumented/default values — see
 * mail-timing.constants.ts for why (the stale-PROCESSING reclaim lease depends on these being
 * bounded well below it).
 */
@Injectable()
export class SmtpMailTransport implements MailTransport {
  /**
   * Test seam only — defaults to the real nodemailer factory in production. Overriding this
   * property lets tests substitute a fake transporter without module-level mocking, which does
   * not fit this project's CJS/NodeNext TypeScript configuration (see smtp-mail-transport.spec.ts).
   */
  transportFactory: typeof createTransport = createTransport;

  constructor(
    private readonly encryption: SecretEncryptionService,
    // Defaulted (never NestJS-relevant — Nest always resolves and passes this explicitly, per
    // worker-app.module.ts) purely so every pre-existing BASIC-only test construction site
    // (`new SmtpMailTransport({ decrypt } as never)`) keeps compiling unchanged; those tests never
    // reach a MICROSOFT_OAUTH2 credential, so this default instance's real fetch is never invoked.
    private readonly oauthTokenProvider: MicrosoftOAuthTokenProvider = new MicrosoftOAuthTokenProvider(),
    private readonly runtimeConfig: ConfigService = new ConfigService(),
  ) {}

  async send(message: PreparedOutboundMessage, config: MailConfiguration): Promise<MailAcceptance | undefined> {
    const transporter = await this.buildTransporter(config).catch(() => {
      throw new SmtpNotStartedError('SMTP transport initialization failed.');
    });
    try {
      const sent = await transporter.sendMail({
        messageId: message.messageId,
        from: { name: message.fromName, address: message.fromAddress },
        to: message.toAddress,
        ...(message.ccAddresses?.length ? { cc: message.ccAddresses } : {}),
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: message.headers,
        // Nodemailer negotiates DSN via EHLO and omits the extension when unsupported.
        // A request or a report is not proof of delivery. Never retry on missing DSN.
        ...(!message.ccAddresses?.length && this.runtimeConfig.get<string>('P2_DSN_REVIEW_CAPTURE_ENABLED') === 'true' &&
          this.runtimeConfig.get<string>('P2_ACTION_QUEUE_ENABLED') === 'true' &&
          this.runtimeConfig.get<string>('IMAP_MODE') === 'real' && config.inboundSyncEnabled &&
          config.imapSecure && message.fromAddress.toLowerCase() === config.imapUsername?.toLowerCase() &&
          message.fromAddress.toLowerCase() === config.smtpUsername.toLowerCase() &&
          message.attemptId && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(message.attemptId)
          ? { dsn: { id: message.attemptId, return: 'headers' as const, notify: ['success', 'failure', 'delay'] as ('success' | 'failure' | 'delay')[], recipient: message.toAddress } }
          : {}),
      });
      return smtpAcceptance(sent, message.toAddress, message.ccAddresses);
    } finally {
      transporter.close();
    }
  }

  /** Phase 3.1 §G — the explicit ADMIN "Test SMTP Connection" action. Uses nodemailer's own
   * `verify()`, which authenticates against the SMTP server without transmitting any message —
   * never a substitute for `send()`, never called from any automatic sending path. Reuses
   * `buildTransporter()` so the connection test can never drift from the exact host/port/secure/
   * auth-resolution logic a real send would use. */
  async verify(config: MailConfiguration): Promise<void> {
    const transporter = await this.buildTransporter(config);
    try {
      await transporter.verify();
    } finally {
      transporter.close();
    }
  }

  private async buildTransporter(config: MailConfiguration) {
    const credentials = config.smtpCredentialsCiphertext
      ? this.encryption.decrypt<SmtpCredentials>(config.smtpCredentialsCiphertext)
      : undefined;
    const auth = await this.resolveAuth(config.smtpUsername, credentials);

    return this.transportFactory({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      // Explicit STARTTLS when not using implicit TLS; never authenticate over cleartext.
      requireTLS: !config.smtpSecure,
      tls: { rejectUnauthorized: true },
      auth,
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });
  }

  /** MICROSOFT_OAUTH2 credentials never reach nodemailer as a password — only a freshly resolved
   * access token, via nodemailer's documented "already have an access token" OAuth2 form (`type:
   * 'OAuth2', user, accessToken`, no clientId/clientSecret/refreshToken given), so nodemailer never
   * itself holds the client secret and never attempts its own token refresh; MicrosoftOAuthTokenProvider
   * remains the single place that ever contacts Microsoft's identity platform. */
  private async resolveAuth(
    username: string,
    credentials: SmtpCredentials | undefined,
  ): Promise<{ type: 'OAuth2'; user: string; accessToken: string } | { user: string; pass: string } | undefined> {
    if (!credentials) return undefined;
    if (isMicrosoftOAuth2Credentials(credentials)) {
      const accessToken = await this.oauthTokenProvider.getAccessToken(credentials);
      return { type: 'OAuth2', user: username, accessToken };
    }
    return { user: username, pass: credentials.password };
  }
}
