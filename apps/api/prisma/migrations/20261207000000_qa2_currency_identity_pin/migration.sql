-- Preserve the pre-QA2 currency FK invariant for new subscriptions, including direct
-- Prisma/CLI inserts. A detached historical subscription can still be edited or deleted.
-- An explicit denomination change must resolve an existing currency definition.
-- Do not reattach detached history merely because a definition is recreated.
-- MariaDB disallows CHECK on a column subject to ON DELETE SET NULL.
-- Currency retirement now explicitly detaches matching subscriptions in its transaction.
ALTER TABLE `subscriptions` DROP FOREIGN KEY `subscriptions_currency_definition_code_fkey`;
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_currency_definition_code_fkey` FOREIGN KEY (`currency_definition_code`) REFERENCES `currencies`(`code`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `subscriptions` ADD CONSTRAINT `qa2_subscription_currency_identity_ck` CHECK (`currency_definition_code` IS NULL OR `currency_definition_code` = `currency`);
CREATE TRIGGER `qa2_subscription_currency_insert_pin` BEFORE INSERT ON `subscriptions` FOR EACH ROW SET NEW.`currency_definition_code` = COALESCE(NEW.`currency_definition_code`, NEW.`currency`);
CREATE TRIGGER `qa2_subscription_currency_update_pin` BEFORE UPDATE ON `subscriptions` FOR EACH ROW SET NEW.`currency_definition_code` = IF(NEW.`currency` <> OLD.`currency`, NEW.`currency`, NEW.`currency_definition_code`);
