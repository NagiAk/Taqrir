CREATE TABLE `report_messages` (
	`id` char(36) NOT NULL,
	`report_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`body_enc` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `report_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `reports` ADD `ydoc_enc` longtext;--> statement-breakpoint
ALTER TABLE `report_messages` ADD CONSTRAINT `report_messages_report_id_reports_id_fk` FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `report_messages` ADD CONSTRAINT `report_messages_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `report_messages_report_idx` ON `report_messages` (`report_id`,`created_at`);