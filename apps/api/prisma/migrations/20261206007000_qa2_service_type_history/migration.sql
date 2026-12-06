-- Preserve original service labels when ADMIN deletes a catalog type.
ALTER TABLE `subscriptions` ADD COLUMN `service_type_name_snapshot` VARCHAR(191) NULL;
ALTER TABLE `service_packages` ADD COLUMN `service_type_name_snapshot` VARCHAR(191) NULL;
ALTER TABLE `subscriptions` DROP FOREIGN KEY `subscriptions_service_type_id_fkey`;
ALTER TABLE `service_packages` DROP FOREIGN KEY `service_packages_service_type_id_fkey`;
ALTER TABLE `subscriptions` MODIFY `service_type_id` VARCHAR(36) NULL;
ALTER TABLE `service_packages` MODIFY `service_type_id` VARCHAR(36) NULL;
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_service_type_id_fkey` FOREIGN KEY (`service_type_id`) REFERENCES `service_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `service_packages` ADD CONSTRAINT `service_packages_service_type_id_fkey` FOREIGN KEY (`service_type_id`) REFERENCES `service_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
