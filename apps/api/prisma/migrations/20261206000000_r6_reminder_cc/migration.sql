-- Nullable additions preserve all existing messages and outbox identities.
ALTER TABLE `communication_outbox` ADD COLUMN `cc_addresses_json` JSON NULL;
ALTER TABLE `email_messages` ADD COLUMN `cc_addresses_json` JSON NULL;
