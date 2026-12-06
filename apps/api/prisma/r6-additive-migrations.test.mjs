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
