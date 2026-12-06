-- QA2: preserve reminder-rule configuration independently of a deleted template.
-- Application transaction disables the rules and cancels safe pending sends before deleting the template.
ALTER TABLE `reminder_rules` DROP FOREIGN KEY `reminder_rules_template_id_fkey`;
ALTER TABLE `reminder_rules` MODIFY `template_id` VARCHAR(36) NULL;
ALTER TABLE `reminder_rules` ADD CONSTRAINT `reminder_rules_template_id_fkey` FOREIGN KEY (`template_id`) REFERENCES `renewal_templates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
