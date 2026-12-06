-- Keep immutable historical issuer IDs (including number uniqueness and receipt logo lookup).
-- Operational issuer relation is independently nullable and backfilled before replacing the old FK.
ALTER TABLE `invoices` ADD COLUMN `billing_entity_live_id` VARCHAR(36) NULL, ADD COLUMN `issuer_type_snapshot` ENUM('COMPANY','INDIVIDUAL') NOT NULL DEFAULT 'COMPANY';
UPDATE `invoices` i JOIN `billing_entities` b ON b.id = i.billing_entity_id SET i.billing_entity_live_id = b.id, i.issuer_type_snapshot = b.issuer_type;
ALTER TABLE `invoices` DROP FOREIGN KEY `invoices_billing_entity_fkey`;
CREATE INDEX `invoices_billing_entity_live_idx` ON `invoices` (`billing_entity_live_id`);
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_billing_entity_live_fkey` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
-- Assets are immutable historical material, not active issuer configuration.
ALTER TABLE `invoice_branding_assets` DROP FOREIGN KEY `invoice_branding_assets_billing_entity_id_fkey`;
