-- Historical human attribution must survive physical removal of the authentication account.
ALTER TABLE `legacy_import_batches` ADD COLUMN `uploaded_by_name_snapshot` VARCHAR(191) NULL;
UPDATE `legacy_import_batches` b JOIN `users` u ON u.id = b.uploaded_by_id SET b.uploaded_by_name_snapshot = u.display_name;
ALTER TABLE `legacy_import_batches` DROP FOREIGN KEY `legacy_import_batches_uploaded_by_id_fkey`;
ALTER TABLE `legacy_import_rows` DROP FOREIGN KEY `legacy_import_rows_approved_by_id_fkey`;
ALTER TABLE `renewal_holds` DROP FOREIGN KEY `renewal_holds_created_by_id_fkey`;
ALTER TABLE `renewal_holds` DROP FOREIGN KEY `renewal_holds_released_by_id_fkey`;
ALTER TABLE `classification_reviews` DROP FOREIGN KEY `classification_reviews_reviewer_id_fkey`;
ALTER TABLE `operator_reply_outbox` DROP FOREIGN KEY `operator_reply_outbox_actor_id_fkey`;
