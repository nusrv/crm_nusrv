-- ONLY after read-only inspection confirms the original first five statements of 009000 completed and both CHECKs are absent.
-- Keep all application writers stopped. Never execute on another state or repeat after partial failure.
ALTER TABLE `customers` DROP FOREIGN KEY `customers_billing_entity_live_fkey`;
ALTER TABLE `customers` ADD CONSTRAINT `customers_billing_entity_live_fkey` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `invoices` DROP FOREIGN KEY `invoices_billing_entity_live_fkey`;
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_billing_entity_live_fkey` FOREIGN KEY (`billing_entity_live_id`) REFERENCES `billing_entities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `customers` ADD CONSTRAINT `customers_issuer_identity_check` CHECK (`billing_entity_live_id` IS NULL OR `billing_entity_live_id` = `billing_entity_id`);
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_issuer_identity_check` CHECK (`billing_entity_live_id` IS NULL OR `billing_entity_live_id` = `billing_entity_id`);
