import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuditModule } from './audit/audit.module';
import { validateEnvironment } from './config/environment';
import { DatabaseModule } from './database/database.module';
import { AiClassificationEnqueueService } from './modules/ai/ai-classification-enqueue.service';
import { AiClassificationService } from './modules/ai/ai-classification.service';
import { AiHealthService } from './modules/ai/ai-health.service';
import { AI_QUEUE } from './modules/ai/ai-queue.constants';
import { AiRoutingEnqueueService } from './modules/ai/ai-routing-enqueue.service';
import { AiRoutingService } from './modules/ai/ai-routing.service';
import { AiClassificationWorker } from './modules/ai/ai.worker';
import { LlmProviderModule } from './modules/ai/llm-provider.module';
import { OperatorReplyOutboundService } from './modules/communications/operator-reply-outbound.service';
import { OPERATOR_REPLY_QUEUE } from './modules/communications/operator-reply-queue.constants';
import { OperatorReplyWorker } from './modules/communications/operator-reply.worker';
import { CustomersModule } from './modules/customers/customers.module';
import { resolveImapAdapterCapability, resolveSmtpAdapterCapability } from './modules/mail/deployment-mail-capability';
import { ImapMailboxReaderFactory } from './modules/mail/imap-mailbox-reader-factory';
import { MailConfigurationResolverService } from './modules/mail/mail-configuration-resolver.service';
import { MailHealthService } from './modules/mail/mail-health.service';
import { IMAP_QUEUE } from './modules/mail/mail-imap-queue.constants';
import { MailImapHealthService } from './modules/mail/mail-imap-health.service';
import { MailInboundCorrelationService } from './modules/mail/mail-inbound-correlation.service';
import { MailInboundIngestService } from './modules/mail/mail-inbound-ingest.service';
import { MailInboundSenderResolutionService } from './modules/mail/mail-inbound-sender-resolution.service';
import { MailSentObservationService } from './modules/mail/mail-sent-observation.service';
import { MailImapWorker } from './modules/mail/mail-imap.worker';
import { MailOutboundService } from './modules/mail/mail-outbound.service';
import { MAIL_QUEUE } from './modules/mail/mail-queue.constants';
import { MAIL_TRANSPORT, type MailTransport } from './modules/mail/mail-transport';
import { MailThreadResolutionService } from './modules/mail/mail-thread-resolution.service';
import { MailWorker } from './modules/mail/mail.worker';
import { MailWorkerObservationService } from './modules/mail/mail-worker-observation.service';
import { MAILBOX_READER_FACTORY, type MailboxReaderFactory } from './modules/mail/mailbox-reader';
import { MicrosoftOAuthTokenProvider } from './modules/mail/microsoft-oauth-token-provider';
import { MockMailboxReaderFactory } from './modules/mail/mock-mailbox-reader-factory';
import { MockMailTransport } from './modules/mail/mock-mail-transport';
import { SmtpMailTransport } from './modules/mail/smtp-mail-transport';
import { RenewalEngineService } from './modules/renewal-cases/renewal-engine.service';
import { RENEWAL_QUEUE } from './modules/renewal-cases/renewal-queue.constants';
import { RenewalTemplateRenderer } from './modules/renewal-cases/renewal-template.renderer';
import { RenewalWorker } from './modules/renewal-cases/renewal.worker';
import { WorkerQueueFoundationModule } from './queue/queue-foundation.module';
import { SecurityModule } from './security/security.module';
import { TimeModule } from './time/time.module';

/**
 * The dedicated worker process. Owns every BullMQ `@Processor` in the system — RenewalWorker,
 * MailWorker/MailOutboundService (Slice B), and (Slice C) MailImapWorker/MailInboundIngestService
 * — exclusively. The API process (app.module.ts) only ever imports the slim MailModule (queue
 * registration + the periodic-scheduler producers); it never provides MailOutboundService /
 * MailInboundIngestService, a transport/reader, or MailWorker/MailImapWorker themselves, so an API
 * instance can never accidentally also become an SMTP-sending or IMAP-syncing worker. Registers
 * BullModule.registerQueue for every queue directly (mirroring the existing RENEWAL_QUEUE
 * registration here) rather than importing a shared module for it, since each process needs its
 * own BullMQ client registration regardless of which side produces vs. consumes.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnvironment }),
    DatabaseModule,
    TimeModule,
    SecurityModule,
    AuditModule,
    WorkerQueueFoundationModule,
    CustomersModule,
    BullModule.registerQueue({ name: RENEWAL_QUEUE }),
    BullModule.registerQueue({ name: MAIL_QUEUE }),
    BullModule.registerQueue({ name: IMAP_QUEUE }),
    BullModule.registerQueue({ name: AI_QUEUE }),
    BullModule.registerQueue({ name: OPERATOR_REPLY_QUEUE }),
    LlmProviderModule,
  ],
  providers: [
    RenewalTemplateRenderer,
    RenewalEngineService,
    RenewalWorker,
    MailConfigurationResolverService,
    MailThreadResolutionService,
    MailHealthService,
    MailOutboundService,
    MicrosoftOAuthTokenProvider,
    MockMailTransport,
    SmtpMailTransport,
    {
      // Phase 3.1 §2B/§2C correction — SMTP_MODE is the ONE retained infrastructure-capability
      // concept (see environment.ts): whether this deployment is even capable of real SMTP at all.
      // MAIL_SEND_ENABLED must never ALSO gate this selection — that would silently route every
      // send through the mock transport whenever the deprecated env var is unset/false, even while
      // MailConfiguration.outboundSendEnabled (the DB, admin-managed, Settings-driven operational
      // switch) says ON, exactly the AI_PROVIDER-style hidden-authority contradiction this
      // correction pass exists to remove. The DB switch is enforced downstream, per-mailbox, by
      // MailConfigurationResolverService inside MailOutboundService.evaluateEligibility() — never
      // here.
      provide: MAIL_TRANSPORT,
      inject: [ConfigService, MockMailTransport, SmtpMailTransport],
      useFactory: (
        config: ConfigService,
        mock: MockMailTransport,
        smtp: SmtpMailTransport,
      ): MailTransport => {
        return resolveSmtpAdapterCapability(config) === 'MOCK' ? mock : smtp;
      },
    },
    MailWorkerObservationService,
    MailWorker,
    MailInboundSenderResolutionService,
    MailInboundCorrelationService,
    MailImapHealthService,
    MailInboundIngestService,
    MockMailboxReaderFactory,
    ImapMailboxReaderFactory,
    {
      provide: MAILBOX_READER_FACTORY,
      inject: [ConfigService, MockMailboxReaderFactory, ImapMailboxReaderFactory],
      useFactory: (
        config: ConfigService,
        mock: MockMailboxReaderFactory,
        real: ImapMailboxReaderFactory,
      ): MailboxReaderFactory => {
        return resolveImapAdapterCapability(config) === 'MOCK' ? mock : real;
      },
    },
    MailSentObservationService,
    MailImapWorker,
    AiClassificationEnqueueService,
    AiHealthService,
    AiClassificationService,
    AiRoutingEnqueueService,
    AiRoutingService,
    AiClassificationWorker,
    OperatorReplyOutboundService,
    OperatorReplyWorker,
  ],
})
export class WorkerAppModule {}
