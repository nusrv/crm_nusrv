-- Preserve contract currency and historical rates when a current definition is deleted.
ALTER TABLE `subscriptions` ADD COLUMN `currency_definition_code` VARCHAR(3) NULL;
UPDATE `subscriptions` SET `currency_definition_code` = `currency`;
ALTER TABLE `subscriptions` DROP FOREIGN KEY `subscriptions_currency_fkey`;
CREATE INDEX `subscriptions_currency_definition_code_idx` ON `subscriptions` (`currency_definition_code`);
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_currency_definition_code_fkey` FOREIGN KEY (`currency_definition_code`) REFERENCES `currencies`(`code`) ON DELETE SET NULL ON UPDATE RESTRICT;
