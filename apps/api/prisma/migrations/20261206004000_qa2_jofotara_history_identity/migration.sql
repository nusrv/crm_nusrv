-- QA2: preserve immutable selected/attempt connection IDs while removing deleted connection credentials.
-- Submission continues to resolve and validate the exact live connection by issuer and ID.
ALTER TABLE `fawtara_submissions` DROP FOREIGN KEY `fawtara_submissions_jofotara_connection_id_fkey`;
ALTER TABLE `invoices` DROP FOREIGN KEY `invoices_selected_connection_id_fkey`;
