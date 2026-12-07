-- Keep customer identity/code and previous issuer identity when the live issuer is deleted.
ALTER TABLE `customers` ADD COLUMN `billing_entity_live_id` VARCHAR(36) NULL, ADD COLUMN `billing_entity_name_snapshot` VARCHAR(191) NULL;
UPDATE `customers` SET `billing_entity_live_id` = `billing_entity_id`;
ALTER TABLE `customers` DROP FOREIGN KEY `customers_billing_entity_id_fkey`;
CREATE INDEX `customers_billing_entity_live_idx` ON `customers` (`billing_entity_live_id`);
ALTER TABLE `customers` ADD CONSTRAINT `customers_billing_entity_live_fkey` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
-- MariaDB forbids CHECK on a column subject to cascading FK updates.
-- Issuer IDs are immutable; RESTRICT preserves the identity on both relations.
ALTER TABLE `customers` DROP FOREIGN KEY `customers_billing_entity_live_fkey`;
ALTER TABLE `customers` ADD CONSTRAINT `customers_billing_entity_live_fkey` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `invoices` DROP FOREIGN KEY `invoices_billing_entity_live_fkey`;
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_billing_entity_live_fkey` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `customers` ADD CONSTRAINT `customers_issuer_identity_check` CHECK (`billing_entity_live_id` IS NULL OR `billing_entity_live_id` = `billing_entity_id`);
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_issuer_identity_check` CHECK (`billing_entity_live_id` IS NULL OR `billing_entity_live_id` = `billing_entity_id`);
