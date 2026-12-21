ALTER TABLE `recordings` ADD `uploaded_by_id` char(36);--> statement-breakpoint
ALTER TABLE `recordings` ADD `provider` varchar(50);--> statement-breakpoint
ALTER TABLE `recordings` ADD `model` varchar(100);--> statement-breakpoint
ALTER TABLE `recordings` ADD `error_code` varchar(100);--> statement-breakpoint
ALTER TABLE `recordings` ADD `transcribed_at` datetime(3);--> statement-breakpoint
ALTER TABLE `recordings` ADD `transcript_edited_at` datetime(3);--> statement-breakpoint
ALTER TABLE `recordings` ADD `audio_deleted_at` datetime(3);--> statement-breakpoint
ALTER TABLE `recordings` ADD CONSTRAINT `recordings_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;