ALTER TABLE `users` ADD COLUMN `password_change_required` BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE `user_mfa_methods` ADD COLUMN `last_used_step` BIGINT NULL;
