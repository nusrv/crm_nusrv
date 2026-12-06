CREATE TABLE `mail_worker_observations` (
  `channel` VARCHAR(32) NOT NULL,
  `token` VARCHAR(36) NOT NULL,
  `state` VARCHAR(32) NOT NULL,
  `observed_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`channel`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
