CREATE TABLE `access_reminders` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`kind` enum('trial_3d','trial_1d','trial_ended','paid_7d','paid_ended') NOT NULL,
	`period_end` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `access_reminders_id` PRIMARY KEY(`id`),
	CONSTRAINT `access_reminders_uq` UNIQUE(`user_id`,`kind`,`period_end`)
);
--> statement-breakpoint
ALTER TABLE `access_reminders` ADD CONSTRAINT `access_reminders_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;