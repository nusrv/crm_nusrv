import { randomUUID, createHash } from 'node:crypto';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import mariadb, { type Connection } from 'mariadb';
import { PrismaClient } from '../src/generated/prisma/client';
import { toMariaDbDriverUrl } from '../src/database/mariadb-url';
import { AuditService } from '../src/audit/audit.service';
import { BillingEntitiesService } from '../src/modules/billing-entities/billing-entities.service';
import { ServiceTypesService } from '../src/modules/service-types/service-types.service';
import { CurrenciesService } from '../src/modules/currencies/currencies.service';
import { RenewalConfigurationService } from '../src/modules/renewal-cases/renewal-configuration.service';
import { RenewalTemplateRenderer } from '../src/modules/renewal-cases/renewal-template.renderer';
import { readMigrationSeries } from './read-all-migrations';

const target = process.env.MARIADB_TEST_DATABASE_URL;
const liveDescribe = target ? describe : describe.skip;
const boundary = '20261206003000_qa2_nullable_reminder_template';
const database = 'nusrv_legacy_qa2_upgrade_test';

function isolatedTarget(): URL {
  const url = new URL(target ?? '');
  if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' ||
      url.pathname !== '/' + database || !url.username || !url.password ||
      /^(root|admin)$/i.test(decodeURIComponent(url.username)) ||
      url.search || url.hash || new URL(process.env.DATABASE_URL ?? '').href !== url.href) {
    throw new Error('QA2 upgrade requires identical URLs for the dedicated disposable schema.');
  }
  return url;
}

const ids = {
  issuer: randomUUID(), customer: randomUUID(), type: randomUUID(), pkg: randomUUID(),
  sub: randomUUID(), staff: randomUUID(), batch: randomUUID(), mailbox: randomUUID(),
  thread: randomUUID(), message: randomUUID(), asset: randomUUID(), invoice: randomUUID(),
  submissionUuid: randomUUID(), connection: randomUUID(), submission: randomUUID(),
  template: randomUUID(), rule: randomUUID(), review: randomUUID(), newReview: randomUUID(),
};
const logo = Buffer.from('synthetic historical branding bytes');
const hash = createHash('sha256').update(logo).digest('hex');
const messageBody = 'Synthetic historical inbound message.';

async function populateOldSchema(db: Connection): Promise<void> {
  // Only pre-QA2 columns. Do not use the generated current Prisma client until
  // every migration has executed. All rows are synthetic and local.
  await db.query(`INSERT INTO users (id, email, display_name, password_hash, updated_at)
    VALUES (?, 'qa2-upgrade@example.test', 'Historical operator', 'fixture-only', NOW(3))`, [ids.staff]);
  await db.query(`INSERT INTO legacy_import_batches (id, source_file_name, source_file_hash, source_file_size, uploaded_by_id, updated_at)
    VALUES (?, 'synthetic.xlsx', ?, 100, ?, NOW(3))`, [ids.batch, hash, ids.staff]);
  await db.query(`INSERT INTO billing_entities (id, code, name, customer_code_prefix, legal_name, payment_scope, issuer_type, updated_at)
    VALUES (?, 'QA2_UPGRADE', 'Historical issuer', 'QAU', 'Historical individual issuer', 'LOCAL', 'INDIVIDUAL', NOW(3))`, [ids.issuer]);
  await db.query(`INSERT INTO customers (id, billing_entity_id, customer_code, name_en, primary_email, updated_at)
    VALUES (?, ?, 'QAU0001', 'Historical buyer', 'qa2-buyer@example.test', NOW(3))`, [ids.customer, ids.issuer]);
  await db.query(`INSERT INTO service_types (id, code, name, updated_at)
    VALUES (?, 'QA2_UPGRADE_TYPE', 'Historical service', NOW(3))`, [ids.type]);
  await db.query(`INSERT INTO service_packages (id, service_type_id, code, name, updated_at)
    VALUES (?, ?, 'QA2_UPGRADE_PACKAGE', 'Historical package', NOW(3))`, [ids.pkg, ids.type]);
  await db.query(`INSERT INTO currencies (code, name, rate_to_jod, effective_date, active, updated_at)
    VALUES ('QZX', 'Synthetic currency', 0.700000000, '2026-01-01', TRUE, NOW(3))`);
  await db.query(`INSERT INTO service_package_terms (id, service_package_id, term_months, currency, standard_selling_price, updated_at)
    VALUES (?, ?, 12, 'QZX', 100.000, NOW(3))`, [randomUUID(), ids.pkg]);
  await db.query(`INSERT INTO subscriptions (id, customer_id, service_type_id, service_package_id, subscription_code,
    name, start_date, renewal_date, billing_frequency, selling_price, currency, exchange_rate_to_jod, selling_price_jod, updated_at)
    VALUES (?, ?, ?, ?, 'QAU0001-S01', 'Historical subscription', '2026-01-01', '2027-01-01', 'ANNUAL', 100.000, 'QZX', 0.700000000, 70.000, NOW(3))`,
    [ids.sub, ids.customer, ids.type, ids.pkg]);
  await db.query(`INSERT INTO mail_configurations (id, billing_entity_id, scope_key, label,
    smtp_host, smtp_port, smtp_username, imap_host, imap_port, imap_username, from_address, from_name, enabled, updated_at)
    VALUES (?, ?, ?, 'Historical mailbox', 'smtp.example.test', 465, 'qa2@example.test', 'imap.example.test', 993,
    'qa2@example.test', 'qa2@example.test', 'Synthetic mailbox', FALSE, NOW(3))`, [ids.mailbox, ids.issuer, 'BILLING_ENTITY:' + ids.issuer]);
  await db.query(`INSERT INTO communication_threads (id, customer_id, mail_configuration_id, subject, last_message_at, updated_at)
    VALUES (?, ?, ?, 'Historical thread', NOW(3), NOW(3))`, [ids.thread, ids.customer, ids.mailbox]);
  await db.query(`INSERT INTO email_messages (id, thread_id, customer_id, direction, subject, from_address,
    to_addresses_json, body_text, occurred_at, mail_configuration_id, updated_at)
    VALUES (?, ?, ?, 'INBOUND', 'Historical thread', 'qa2-buyer@example.test', ?, ?, NOW(3), ?, NOW(3))`,
    [ids.message, ids.thread, ids.customer, JSON.stringify(['qa2@example.test']), messageBody, ids.mailbox]);
  await db.query(`INSERT INTO mail_dsn_reviews (id, identity_key, mail_configuration_id, folder, uid_validity, uid,
    reason, source_sha256, subject, from_address, body_text, occurred_at)
    VALUES (?, ?, ?, 'INBOX', 7, 42, 'REPORT_SHAPED', ?, 'Historical review', 'reports@example.test', ?, NOW(3))`,
    [ids.review, 'fixture:' + ids.review, ids.mailbox, hash, messageBody]);
  await db.query(`INSERT INTO invoice_branding_assets (id, billing_entity_id, sha256, mime_type, bytes)
    VALUES (?, ?, ?, 'image/png', ?)`, [ids.asset, ids.issuer, hash, logo]);
  await db.query(`INSERT INTO jofotara_connections (id, billing_entity_id, display_name, income_source_sequence, enabled, updated_at)
    VALUES (?, ?, 'Historical connection', 'fixture', FALSE, NOW(3))`, [ids.connection, ids.issuer]);
  await db.query(`INSERT INTO invoices (id, customer_id, billing_entity_id, source_subscription_id, status,
    internal_reference, invoice_date, currency_code, period_start, period_end, customer_code_snapshot,
    customer_name_en_snapshot, issuer_code_snapshot, issuer_legal_name_snapshot, subtotal, grand_total,
    submission_uuid, selected_connection_id, issuer_logo_asset_id, updated_at)
    VALUES (?, ?, ?, ?, 'FAWTARA_REJECTED', 'QAU-INV-2026-000001', '2026-12-01', 'QZX', '2027-01-01', '2027-12-31',
    'QAU0001', 'Historical buyer', 'QA2_UPGRADE', 'Historical individual issuer', 100.000, 100.000, ?, ?, ?, NOW(3))`,
    [ids.invoice, ids.customer, ids.issuer, ids.sub, ids.submissionUuid, ids.connection, ids.asset]);
  await db.query(`INSERT INTO fawtara_submissions (id, invoice_id, jofotara_connection_id, attempt_number, business_id,
    business_uuid, request_xml_hash, request_xml, connection_name_snapshot, income_source_snapshot, outcome, actor_id)
    VALUES (?, ?, ?, 1, 'fixture', ?, ?, '<fixture/>', 'Historical connection', 'fixture', 'REJECTED', ?)`,
    [ids.submission, ids.invoice, ids.connection, ids.submissionUuid, hash, ids.staff]);
  await db.query(`INSERT INTO renewal_templates (id, code, name, subject_template, body_template, updated_at)
    VALUES (?, 'QA2_UPGRADE_TEMPLATE', 'Historical template', 'Subject', 'Body', NOW(3))`, [ids.template]);
  await db.query(`INSERT INTO reminder_rules (id, code, name, days_before_due, template_id, updated_at)
    VALUES (?, 'QA2_UPGRADE_RULE', 'Historical reminder', 30, ?, NOW(3))`, [ids.rule, ids.template]);
}

liveDescribe('QA2 populated historical schema upgrade', () => {
  let connection: Connection;
  let prisma: PrismaClient;

  beforeAll(async () => {
    const url = isolatedTarget();
    connection = await mariadb.createConnection({
      host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password), database, multipleStatements: true,
    });
    const rows: Array<{ db_name: string; table_count: number | bigint }> = await connection.query(
      'SELECT DATABASE() AS db_name, (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()) AS table_count',
    );
    if (rows[0]?.db_name !== database || Number(rows[0]?.table_count) !== 0)
      throw new Error('QA2 upgrade refuses a nonempty or mismatched schema.');
    const migrations = readMigrationSeries();
    const split = migrations.findIndex(({ name }) => name === boundary);
    if (split < 1) throw new Error('QA2 historical migration boundary missing.');
    await connection.query(migrations.slice(0, split).map(({ sql }) => sql).join('\n'));
    await populateOldSchema(connection);
    // Separate each migration so a failure identifies the exact boundary.
    for (const { name, sql } of migrations.slice(split)) {
      try { await connection.query(sql); }
      catch (cause) { throw new Error('Populated upgrade failed at ' + name, { cause }); }
    }
    prisma = new PrismaClient({ adapter: new PrismaMariaDb(toMariaDbDriverUrl(url.href)) });
  }, 120_000);

  afterAll(async () => {
    // Intentionally do not drop anything. Keep the disposable evidence for
    // inspection on failure; a DBA must recreate an empty schema for a rerun.
    try { await prisma?.$disconnect(); }
    finally { await connection?.end(); }
  }, 120_000);

  it('backfills live pointers and retains financial, communication and attribution data, then permits local retirement', async () => {
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: ids.customer } })).toMatchObject({
      billingEntityId: ids.issuer, billingEntityLiveId: ids.issuer, customerCode: 'QAU0001',
    });
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: ids.invoice } })).toMatchObject({
      billingEntityId: ids.issuer, billingEntityLiveId: ids.issuer, issuerTypeSnapshot: 'INDIVIDUAL',
      selectedConnectionId: ids.connection, issuerLogoAssetId: ids.asset,
    });
    expect(await prisma.invoiceBrandingAsset.findUniqueOrThrow({ where: { id: ids.asset } })).toMatchObject({
      billingEntityId: ids.issuer, billingEntityLiveId: ids.issuer, sha256: hash,
    });
    expect(await prisma.communicationThread.findUniqueOrThrow({ where: { id: ids.thread } })).toMatchObject({
      mailConfigurationId: ids.mailbox, mailConfigurationLiveId: ids.mailbox,
    });
    expect(await prisma.emailMessage.findUniqueOrThrow({ where: { id: ids.message } })).toMatchObject({
      mailConfigurationId: ids.mailbox, mailConfigurationLiveId: ids.mailbox, bodyText: messageBody,
    });
    expect(await prisma.legacyImportBatch.findUniqueOrThrow({ where: { id: ids.batch } })).toMatchObject({
      uploadedById: ids.staff, uploadedByNameSnapshot: 'Historical operator',
    });
    expect(await prisma.subscription.findUniqueOrThrow({ where: { id: ids.sub } })).toMatchObject({
      currency: 'QZX', currencyDefinitionCode: 'QZX', serviceTypeId: ids.type,
    });

    // The old append-only review trigger must not prevent a populated upgrade;
    // both old and newly captured evidence must retain the original mailbox label.
    expect(await prisma.mailDsnReview.findUniqueOrThrow({ where: { id: ids.review } })).toMatchObject({
      mailConfigurationId: ids.mailbox, mailConfigurationLiveId: ids.mailbox,
      mailConfigurationLabelSnapshot: 'Historical mailbox', sourceSha256: hash, bodyText: messageBody,
    });
    await prisma.mailDsnReview.create({ data: {
      id: ids.newReview, identityKey: 'fixture:' + ids.newReview, mailConfigurationId: ids.mailbox,
      folder: 'INBOX', uidValidity: 7n, uid: 43n, reason: 'REPORT_SHAPED', sourceSha256: hash,
      subject: 'New review', fromAddress: 'reports@example.test', bodyText: messageBody, occurredAt: new Date(),
    } });
    expect(await prisma.mailDsnReview.findUniqueOrThrow({ where: { id: ids.newReview } })).toMatchObject({
      mailConfigurationLiveId: ids.mailbox, mailConfigurationLabelSnapshot: 'Historical mailbox',
    });
    await expect(prisma.mailDsnReview.update({ where: { id: ids.review }, data: { bodyText: 'tampered' } })).rejects.toThrow();
    await expect(prisma.mailDsnReview.update({ where: { id: ids.review }, data: { mailConfigurationLiveId: null } })).rejects.toThrow();
    await expect(prisma.mailDsnReview.delete({ where: { id: ids.review } })).rejects.toThrow();
    const audit = new AuditService(prisma as never);
    const ctx = { actorId: ids.staff };
    await new RenewalConfigurationService(prisma as never, audit, new RenewalTemplateRenderer()).removeTemplate(ids.template, ctx);
    await new ServiceTypesService(prisma as never, audit).remove(ids.type, ctx);
    await new CurrenciesService(prisma as never, audit).remove('QZX', ctx);
    await new BillingEntitiesService(prisma as never, audit, {} as never).remove(ids.issuer, ctx);
    await prisma.user.delete({ where: { id: ids.staff } });

    expect(await prisma.reminderRule.findUniqueOrThrow({ where: { id: ids.rule } })).toMatchObject({ templateId: null, enabled: false });
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: ids.customer } })).toMatchObject({
      billingEntityId: ids.issuer, billingEntityLiveId: null, billingEntityNameSnapshot: 'Historical issuer', customerCode: 'QAU0001',
    });
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: ids.sub } });
    expect(sub).toMatchObject({ currency: 'QZX', currencyDefinitionCode: null, serviceTypeId: null,
      serviceTypeNameSnapshot: 'Historical service', servicePackageId: ids.pkg });
    expect(sub.sellingPrice.toFixed(3)).toBe('100.000');
    expect(sub.sellingPriceJod?.toFixed(3)).toBe('70.000');
    expect(sub.renewalDate.toISOString().slice(0, 10)).toBe('2027-01-01');
    expect(await prisma.servicePackage.findUniqueOrThrow({ where: { id: ids.pkg }, include: { terms: true } })).toMatchObject({
      serviceTypeId: null, active: false, terms: [expect.objectContaining({ currency: 'QZX', active: false })],
    });
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: ids.invoice } });
    expect(invoice).toMatchObject({ billingEntityId: ids.issuer, billingEntityLiveId: null,
      issuerTypeSnapshot: 'INDIVIDUAL', issuerLogoAssetId: ids.asset, selectedConnectionId: ids.connection,
      issuerLegalNameSnapshot: 'Historical individual issuer' });
    expect(invoice.grandTotal.toFixed(3)).toBe('100.000');
    const asset = await prisma.invoiceBrandingAsset.findUniqueOrThrow({ where: { id: ids.asset } });
    expect(asset).toMatchObject({ billingEntityId: ids.issuer, billingEntityLiveId: null, sha256: hash });
    expect(Buffer.from(asset.bytes)).toEqual(logo);
    expect(await prisma.fawtaraSubmission.findUniqueOrThrow({ where: { id: ids.submission } })).toMatchObject({
      joFotaraConnectionId: ids.connection, actorId: ids.staff, outcome: 'REJECTED',
    });
    expect(await prisma.communicationThread.findUniqueOrThrow({ where: { id: ids.thread } })).toMatchObject({
      mailConfigurationId: ids.mailbox, mailConfigurationLiveId: null, mailConfigurationLabelSnapshot: 'Historical mailbox',
    });
    expect(await prisma.emailMessage.findUniqueOrThrow({ where: { id: ids.message } })).toMatchObject({
      mailConfigurationId: ids.mailbox, mailConfigurationLiveId: null, bodyText: messageBody,
    });
    expect(await prisma.legacyImportBatch.findUniqueOrThrow({ where: { id: ids.batch } })).toMatchObject({
      uploadedById: ids.staff, uploadedByNameSnapshot: 'Historical operator',
    });
    expect(await prisma.billingEntity.findUnique({ where: { id: ids.issuer } })).toBeNull();
    expect(await prisma.mailConfiguration.findUnique({ where: { id: ids.mailbox } })).toBeNull();
    for (const id of [ids.review, ids.newReview]) {
      const review = await prisma.mailDsnReview.findUniqueOrThrow({ where: { id } });
      expect(review).toMatchObject({ mailConfigurationId: ids.mailbox, mailConfigurationLiveId: null,
        mailConfigurationLabelSnapshot: 'Historical mailbox', sourceSha256: hash, bodyText: messageBody });
      await expect(prisma.mailDsnReview.update({ where: { id }, data: { subject: 'tampered' } })).rejects.toThrow();
      await expect(prisma.mailDsnReview.delete({ where: { id } })).rejects.toThrow();
    }
    expect(await prisma.joFotaraConnection.findUnique({ where: { id: ids.connection } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: ids.staff } })).toBeNull();

    // New rows still must identify an existing live issuer and mailbox.
    await expect(prisma.customer.create({ data: {
      billingEntityId: ids.issuer, customerCode: 'QAU0002', nameEn: 'Invalid buyer', primaryEmail: 'invalid@example.test',
    } })).rejects.toThrow();
    await expect(prisma.communicationThread.create({ data: {
      mailConfigurationId: ids.mailbox, subject: 'Invalid new thread', lastMessageAt: new Date(),
    } })).rejects.toThrow();
    await expect(prisma.mailDsnReview.create({ data: {
      identityKey: 'fixture:' + randomUUID(), mailConfigurationId: ids.mailbox,
      folder: 'INBOX', uidValidity: 7n, uid: 44n, reason: 'REPORT_SHAPED', sourceSha256: hash,
      subject: 'Invalid new review', fromAddress: 'reports@example.test', bodyText: messageBody, occurredAt: new Date(),
    } })).rejects.toThrow();
    await prisma.subscription.update({ where: { id: ids.sub }, data: { notes: 'Historical edit remains possible' } });
    expect(await prisma.subscription.findUniqueOrThrow({ where: { id: ids.sub }, select: { currencyDefinitionCode: true } })).toEqual({ currencyDefinitionCode: null });
  }, 120_000);
});
