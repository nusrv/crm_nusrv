import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const schema = readFileSync(new URL('./schema.prisma', import.meta.url), 'utf8');
function statements(name) {
  return readFileSync(new URL('./migrations/' + name + '/migration.sql', import.meta.url), 'utf8')
    .replace(/^\s*--[^\r\n]*/gm, '').split(';').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
function model(name) {
  const start = schema.indexOf('model ' + name + ' {');
  assert.ok(start >= 0, 'Missing model ' + name);
  return schema.slice(start, schema.indexOf('\n}', start) + 2);
}

test('R6 CC and staff security migrations preserve existing records and defaults', () => {
  assert.deepEqual(statements('20261206000000_r6_reminder_cc'), [
    'ALTER TABLE `communication_outbox` ADD COLUMN `cc_addresses_json` JSON NULL',
    'ALTER TABLE `email_messages` ADD COLUMN `cc_addresses_json` JSON NULL',
  ]);
  assert.deepEqual(statements('20261206001000_r6_staff_security'), [
    'ALTER TABLE `users` ADD COLUMN `password_change_required` BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE `user_mfa_methods` ADD COLUMN `last_used_step` BIGINT NULL',
  ]);
  for (const name of ['CommunicationOutbox', 'EmailMessage']) assert.match(model(name), /ccAddressesJson\s+Json\?\s+@map\("cc_addresses_json"\)/);
  assert.match(model('User'), /passwordChangeRequired\s+Boolean\s+@default\(false\)\s+@map\("password_change_required"\)/);
  assert.match(model('UserMfaMethod'), /lastUsedStep\s+BigInt\?\s+@map\("last_used_step"\)/);
});

test('R6 worker observations add only a dedicated telemetry table', () => {
  assert.deepEqual(statements('20261206002000_r6_mail_worker_observation'), [
    'CREATE TABLE `mail_worker_observations` ( `channel` VARCHAR(32) NOT NULL, `token` VARCHAR(36) NOT NULL, `state` VARCHAR(32) NOT NULL, `observed_at` DATETIME(3) NOT NULL, PRIMARY KEY (`channel`) ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
  ]);
  const m = model('MailWorkerObservation');
  assert.match(m, /channel\s+String\s+@id\s+@db.VarChar\(32\)/);
  assert.match(m, /token\s+String\s+@db.VarChar\(36\)/);
  assert.match(m, /state\s+String\s+@db.VarChar\(32\)/);
  assert.match(m, /observedAt\s+DateTime\s+@map\("observed_at"\)/);
  assert.match(m, /@@map\("mail_worker_observations"\)/);
});

test('QA2 upgrades historical append-only review evidence without allowing direct updates', () => {
  const sql = statements('20261206010000_qa2_mailbox_history');
  const drop = sql.findIndex(s => s === 'DROP TRIGGER `mail_dsn_reviews_no_update`');
  const backfill = sql.findIndex(s => s.startsWith('UPDATE `mail_dsn_reviews` r JOIN'));
  const restore = sql.findIndex(s => s.startsWith('CREATE TRIGGER `mail_dsn_reviews_no_update` BEFORE UPDATE'));
  const fk = sql.find(s => s.includes('ADD CONSTRAINT `qa2_review_mail_live_fk`'));
  const pin = sql.find(s => s.startsWith('CREATE TRIGGER `qa2_review_mail_pin` BEFORE INSERT'));
  assert.ok(drop >= 0 && backfill > drop && restore > backfill);
  assert.match(sql[backfill], /r\.mail_configuration_live_id = m\.id, r\.mail_configuration_label_snapshot = m\.label/);
  assert.match(sql[restore], /SIGNAL SQLSTATE '45000'/);
  assert.ok(!sql.some(s => s === 'DROP TRIGGER `mail_dsn_reviews_no_delete`'));
  assert.match(fk ?? '', /ON DELETE SET NULL ON UPDATE RESTRICT/);
  assert.match(pin ?? '', /NEW\.`mail_configuration_live_id` = NEW\.`mail_configuration_id`/);
  assert.match(pin ?? '', /NEW\.`mail_configuration_label_snapshot` = \(SELECT m\.label/);
  assert.match(model('MailDsnReview'), /onDelete: SetNull, onUpdate: Restrict, map: "qa2_review_mail_live_fk"/);
});

test('QA2 MariaDB identity CHECKs follow restrictive foreign keys rather than referential write actions', () => {
  const issuer = statements('20261206009000_qa2_customer_issuer_history');
  for (const table of ['customers', 'invoices']) {
    const drop = issuer.findIndex(s => s === 'ALTER TABLE `' + table + '` DROP FOREIGN KEY `' + table + '_billing_entity_live_fkey`');
    const fk = issuer.findIndex((s, i) => i > drop && s.startsWith('ALTER TABLE `' + table + '` ADD CONSTRAINT `' + table + '_billing_entity_live_fkey` FOREIGN KEY'));
    const check = issuer.findIndex(s => s.includes('ADD CONSTRAINT `' + table + '_issuer_identity_check` CHECK'));
    assert.ok(drop >= 0 && fk === drop + 1 && check > fk);
    assert.match(issuer[fk], /ON DELETE RESTRICT ON UPDATE RESTRICT$/);
    assert.match(model(table === 'customers' ? 'Customer' : 'Invoice'), /onDelete: Restrict, onUpdate: Restrict, map: "/);
  }
  const mailbox = statements('20261206010000_qa2_mailbox_history');
  assert.match(mailbox.find(s => s.includes('ADD CONSTRAINT `qa2_branding_issuer_live_fk`')) ?? '', /ON DELETE RESTRICT ON UPDATE RESTRICT$/);
  assert.match(model('InvoiceBrandingAsset'), /onDelete: Restrict, onUpdate: Restrict, map: "qa2_branding_issuer_live_fk"/);
  const currency = statements('20261207000000_qa2_currency_identity_pin');
  assert.equal(currency[0], 'ALTER TABLE `subscriptions` DROP FOREIGN KEY `subscriptions_currency_definition_code_fkey`');
  assert.match(currency[1], /ADD CONSTRAINT `subscriptions_currency_definition_code_fkey`.*ON DELETE RESTRICT ON UPDATE RESTRICT$/);
  assert.match(currency[2], /ADD CONSTRAINT `qa2_subscription_currency_identity_ck` CHECK/);
  assert.match(model('Subscription'), /fields: \[currencyDefinitionCode\], references: \[code\], onDelete: Restrict, onUpdate: Restrict/);
});

test('QA2 recovery suffix matches corrected migration and never recreates the same FK name in one ALTER', () => {
  const issuer = statements('20261206009000_qa2_customer_issuer_history');
  const recovery = readFileSync(new URL('../../../docs/deployment/qa2-customer-issuer-recovery.sql', import.meta.url), 'utf8')
    .replace(/^\s*--[^\r\n]*/gm, '').split(';').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(recovery, issuer.slice(5));
  assert.equal(recovery.length, 6);
  for (const s of [...issuer, ...statements('20261207000000_qa2_currency_identity_pin')]) {
    assert.doesNotMatch(s, /DROP FOREIGN KEY.*ADD CONSTRAINT/);
  }
});
