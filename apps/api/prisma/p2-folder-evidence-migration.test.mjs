// Source-only P2.B guard: node --test apps/api/prisma/p2-folder-evidence-migration.test.mjs
// This test does NOT connect to MariaDB or activate any new mail worker.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ddl = readFileSync(
  new URL('./migrations/20261123014000_p2_folder_scoped_evidence_cursors/migration.sql', import.meta.url),
  'utf8',
);
const schema = readFileSync(new URL('./schema.prisma', import.meta.url), 'utf8');
const epochDdl = readFileSync(new URL('./migrations/20261125003000_p2_sent_connection_epoch/migration.sql', import.meta.url), 'utf8');
const qa2Ddl = readFileSync(new URL('./migrations/20261206010000_qa2_mailbox_history/migration.sql', import.meta.url), 'utf8');
const checkpoint = schema.match(/model MailEvidenceFolderCheckpoint \{[\s\S]*?\n\}/)?.[0] ?? '';

test('P2.B migration is one purely additive table and does not modify existing IMAP cursors', () => {
  const statements = ddl
    .replace(/^\s*--[^\n]*/gm, '')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
  assert.equal(statements.length, 2);
  assert.match(statements[0], /^CREATE TABLE `mail_evidence_folder_checkpoints`/);
  assert.match(statements[1], /^ALTER TABLE `mail_evidence_folder_checkpoints`/);
  assert.doesNotMatch(ddl, /\b(?:INSERT|UPDATE|DELETE|DROP|TRUNCATE)\s+(?:INTO\s+|FROM\s+|TABLE\s+)?`?(?:mail_configurations|email_messages|communication_outbox)`?\b/mi);
  assert.doesNotMatch(ddl, /ALTER TABLE `mail_configurations`/);
  assert.doesNotMatch(ddl, /last_sync_uid|last_synced_at|inbound_sync_enabled/i);
});

test('P2.B new folder polling is disabled for every created checkpoint until explicit activation', () => {
  assert.match(ddl, /`sync_enabled` BOOLEAN NOT NULL DEFAULT false/);
  assert.match(ddl, /`uid_validity` BIGINT NULL/);
  assert.match(ddl, /`last_uid` BIGINT NULL/);
  assert.match(ddl, /`capability` VARCHAR\(24\) NOT NULL DEFAULT 'UNPROBED'/);
  assert.match(schema, /syncEnabled\s+Boolean\s+@default\(false\) @map\("sync_enabled"\)/);
  assert.match(schema, /model MailEvidenceFolderCheckpoint \{/);
  assert.match(schema, /evidenceFolderCheckpoints\s+MailEvidenceFolderCheckpoint\[\]/);
});

test('P2.B exact-folder uniqueness, index names and relationship agree in SQL and Prisma', () => {
  const names = [
    'mail_evidence_folder_checkpoints_config_identity_uq',
    'mail_evidence_folder_checkpoints_config_kind_idx',
    'mail_evidence_folder_checkpoints_sync_enabled_idx',
  ];
  for (const name of names) {
    assert.ok(name.length <= 64, `${name} exceeds MariaDB identifier limit`);
    assert.ok(ddl.includes(name), `SQL missing ${name}`);
    assert.ok(checkpoint.includes(name), `Prisma missing ${name}`);
  }
  // The original P2.B FK is replaced by the QA2 live pointer, never by cascading history deletion.
  const originalFk = 'mail_evidence_folder_checkpoints_configuration_fkey';
  const liveFk = 'qa2_checkpoint_mail_live_fk';
  assert.ok(originalFk.length <= 64 && liveFk.length <= 64);
  assert.ok(ddl.includes(originalFk));
  assert.match(ddl, /ON DELETE RESTRICT ON UPDATE CASCADE/);
  assert.match(epochDdl, /ADD UNIQUE INDEX `mail_evidence_folder_checkpoints_config_identity_uq`\s*\(`mail_configuration_id`, `folder_identity_key`, `connection_generation`\)/);
  assert.match(checkpoint, /@@unique\(\[mailConfigurationId, folderIdentityKey, connectionGeneration\], map: "mail_evidence_folder_checkpoints_config_identity_uq"\)/);
  assert.match(qa2Ddl, /UPDATE `mail_evidence_folder_checkpoints` SET `mail_configuration_live_id` = `mail_configuration_id`/);
  assert.match(qa2Ddl, /ALTER TABLE `mail_evidence_folder_checkpoints` DROP FOREIGN KEY `mail_evidence_folder_checkpoints_configuration_fkey`/);
  assert.match(qa2Ddl, /ADD CONSTRAINT `qa2_checkpoint_mail_live_fk` FOREIGN KEY \(`mail_configuration_live_id`\) REFERENCES `mail_configurations`\(`id`\) ON DELETE RESTRICT ON UPDATE RESTRICT/);
  assert.match(qa2Ddl, /ADD CONSTRAINT `qa2_checkpoint_mail_live_ck` CHECK \(`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`\)/);
  assert.match(qa2Ddl, /CREATE TRIGGER `qa2_checkpoint_mail_pin` BEFORE INSERT ON `mail_evidence_folder_checkpoints` FOR EACH ROW SET NEW\.`mail_configuration_live_id` = NEW\.`mail_configuration_id`/);
  assert.doesNotMatch(checkpoint, /mail_evidence_folder_checkpoints_configuration_fkey/);
  assert.match(checkpoint, /mailConfigurationId\s+String\s+@map\("mail_configuration_id"\)/);
  assert.match(checkpoint, /mailConfigurationLiveId\s+String\?\s+@map\("mail_configuration_live_id"\)/);
  assert.match(checkpoint, /mailConfiguration\s+MailConfiguration\?\s+@relation\(fields: \[mailConfigurationLiveId\], references: \[id\], onDelete: Restrict, onUpdate: Restrict, map: "qa2_checkpoint_mail_live_fk"\)/);
  assert.match(checkpoint, /@@index\(\[mailConfigurationLiveId\], map: "qa2_checkpoint_mail_live_idx"\)/);
  assert.match(ddl, /UNIQUE INDEX `mail_evidence_folder_checkpoints_config_identity_uq`\(`mail_configuration_id`, `folder_identity_key`\)/);
});
