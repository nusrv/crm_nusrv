-- Keep historical source IDs; only the current operational connection is nullable.
-- New inserts must pin an existing live configuration, including direct Prisma and CLI writers.

ALTER TABLE `operator_reply_outbox` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL;
UPDATE `operator_reply_outbox` SET `mail_configuration_live_id` = `mail_configuration_id`;
ALTER TABLE `operator_reply_outbox` DROP FOREIGN KEY `operator_reply_outbox_mail_configuration_id_fkey`;
CREATE INDEX `qa2_reply_mail_live_idx` ON `operator_reply_outbox` (`mail_configuration_live_id`);
ALTER TABLE `operator_reply_outbox` ADD CONSTRAINT `qa2_reply_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `operator_reply_outbox` ADD CONSTRAINT `qa2_reply_mail_live_ck` CHECK (`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`);
CREATE TRIGGER `qa2_reply_mail_pin` BEFORE INSERT ON `operator_reply_outbox` FOR EACH ROW SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`;

ALTER TABLE `communication_threads` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL, ADD COLUMN `mail_configuration_label_snapshot` VARCHAR(191) NULL, ADD COLUMN `mail_configuration_environment_snapshot` VARCHAR(24) NULL;
UPDATE `communication_threads` SET `mail_configuration_live_id` = `mail_configuration_id`;
ALTER TABLE `communication_threads` DROP FOREIGN KEY `communication_threads_mail_configuration_id_fkey`;
CREATE INDEX `qa2_thread_mail_live_idx` ON `communication_threads` (`mail_configuration_live_id`);
ALTER TABLE `communication_threads` ADD CONSTRAINT `qa2_thread_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `communication_threads` ADD CONSTRAINT `qa2_thread_mail_live_ck` CHECK (`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`);
CREATE TRIGGER `qa2_thread_mail_pin` BEFORE INSERT ON `communication_threads` FOR EACH ROW SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`;

ALTER TABLE `email_messages` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL;
UPDATE `email_messages` SET `mail_configuration_live_id` = `mail_configuration_id`;
ALTER TABLE `email_messages` DROP FOREIGN KEY `email_messages_mail_configuration_id_fkey`;
CREATE INDEX `qa2_email_mail_live_idx` ON `email_messages` (`mail_configuration_live_id`);
ALTER TABLE `email_messages` ADD CONSTRAINT `qa2_email_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `email_messages` ADD CONSTRAINT `qa2_email_mail_live_ck` CHECK (`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`);
CREATE TRIGGER `qa2_email_mail_pin` BEFORE INSERT ON `email_messages` FOR EACH ROW SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`;

ALTER TABLE `mail_evidence_folder_checkpoints` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL;
UPDATE `mail_evidence_folder_checkpoints` SET `mail_configuration_live_id` = `mail_configuration_id`;
ALTER TABLE `mail_evidence_folder_checkpoints` DROP FOREIGN KEY `mail_evidence_folder_checkpoints_configuration_fkey`;
CREATE INDEX `qa2_checkpoint_mail_live_idx` ON `mail_evidence_folder_checkpoints` (`mail_configuration_live_id`);
ALTER TABLE `mail_evidence_folder_checkpoints` ADD CONSTRAINT `qa2_checkpoint_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `mail_evidence_folder_checkpoints` ADD CONSTRAINT `qa2_checkpoint_mail_live_ck` CHECK (`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`);
CREATE TRIGGER `qa2_checkpoint_mail_pin` BEFORE INSERT ON `mail_evidence_folder_checkpoints` FOR EACH ROW SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`;

ALTER TABLE `mail_provider_evidence_bindings` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL;
UPDATE `mail_provider_evidence_bindings` SET `mail_configuration_live_id` = `mail_configuration_id`;
ALTER TABLE `mail_provider_evidence_bindings` DROP FOREIGN KEY `mail_provider_bindings_config_fk`;
CREATE INDEX `qa2_binding_mail_live_idx` ON `mail_provider_evidence_bindings` (`mail_configuration_live_id`);
ALTER TABLE `mail_provider_evidence_bindings` ADD CONSTRAINT `qa2_binding_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `mail_provider_evidence_bindings` ADD CONSTRAINT `qa2_binding_mail_live_ck` CHECK (`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`);
CREATE TRIGGER `qa2_binding_mail_pin` BEFORE INSERT ON `mail_provider_evidence_bindings` FOR EACH ROW SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`;

ALTER TABLE `mail_dsn_follow_ups` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL, ADD COLUMN `mail_configuration_label_snapshot` VARCHAR(191) NULL;
UPDATE `mail_dsn_follow_ups` SET `mail_configuration_live_id` = `mail_configuration_id`;
ALTER TABLE `mail_dsn_follow_ups` DROP FOREIGN KEY `mail_dsn_follow_ups_config_fk`;
CREATE INDEX `qa2_followup_mail_live_idx` ON `mail_dsn_follow_ups` (`mail_configuration_live_id`);
ALTER TABLE `mail_dsn_follow_ups` ADD CONSTRAINT `qa2_followup_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `mail_dsn_follow_ups` ADD CONSTRAINT `qa2_followup_mail_live_ck` CHECK (`mail_configuration_live_id` IS NULL OR `mail_configuration_live_id` = `mail_configuration_id`);
CREATE TRIGGER `qa2_followup_mail_pin` BEFORE INSERT ON `mail_dsn_follow_ups` FOR EACH ROW SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`;

-- DSN review evidence is append-only. The existing BEFORE UPDATE trigger
-- also rejects migration backfills, so suspend it only for the two new metadata
-- columns during this offline migration, and restore it immediately.
ALTER TABLE `mail_dsn_reviews` ADD COLUMN `mail_configuration_live_id` VARCHAR(36) NULL, ADD COLUMN `mail_configuration_label_snapshot` VARCHAR(191) NULL;
DROP TRIGGER `mail_dsn_reviews_no_update`;
UPDATE `mail_dsn_reviews` r JOIN `mail_configurations` m ON m.id = r.mail_configuration_id
SET r.mail_configuration_live_id = m.id, r.mail_configuration_label_snapshot = m.label;
CREATE TRIGGER `mail_dsn_reviews_no_update` BEFORE UPDATE ON `mail_dsn_reviews`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Review evidence is append-only';
ALTER TABLE `mail_dsn_reviews` DROP FOREIGN KEY `mail_dsn_reviews_config_fk`;
CREATE INDEX `qa2_review_mail_live_idx` ON `mail_dsn_reviews` (`mail_configuration_live_id`);
-- MariaDB foreign-key actions do not activate row triggers. Only the live
-- reference is nulled on mailbox retirement; original evidence remains immutable.
-- The insert pin and restored update trigger enforce identity equality without
-- a CHECK constraint over a column subject to a referential SET NULL action.
ALTER TABLE `mail_dsn_reviews` ADD CONSTRAINT `qa2_review_mail_live_fk` FOREIGN KEY (`mail_configuration_live_id`) REFERENCES `mail_configurations`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;
CREATE TRIGGER `qa2_review_mail_pin` BEFORE INSERT ON `mail_dsn_reviews` FOR EACH ROW
SET NEW.`mail_configuration_live_id` = NEW.`mail_configuration_id`,
    NEW.`mail_configuration_label_snapshot` = (SELECT m.label FROM `mail_configurations` m WHERE m.id = NEW.`mail_configuration_id`);

-- New direct inserts must retain the former live issuer FK invariant.
CREATE TRIGGER `qa2_customer_issuer_pin` BEFORE INSERT ON `customers` FOR EACH ROW SET NEW.`billing_entity_live_id` = NEW.`billing_entity_id`;
CREATE TRIGGER `qa2_invoice_issuer_pin` BEFORE INSERT ON `invoices` FOR EACH ROW SET NEW.`billing_entity_live_id` = NEW.`billing_entity_id`;
ALTER TABLE `invoice_branding_assets` ADD COLUMN `billing_entity_live_id` VARCHAR(36) NULL;
UPDATE `invoice_branding_assets` SET `billing_entity_live_id` = `billing_entity_id`;
CREATE INDEX `qa2_branding_issuer_live_idx` ON `invoice_branding_assets` (`billing_entity_live_id`);
ALTER TABLE `invoice_branding_assets` ADD CONSTRAINT `qa2_branding_issuer_live_fk` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `invoice_branding_assets` ADD CONSTRAINT `qa2_branding_issuer_live_ck` CHECK (`billing_entity_live_id` IS NULL OR `billing_entity_live_id` = `billing_entity_id`);
CREATE TRIGGER `qa2_branding_issuer_pin` BEFORE INSERT ON `invoice_branding_assets` FOR EACH ROW SET NEW.`billing_entity_live_id` = NEW.`billing_entity_id`;
