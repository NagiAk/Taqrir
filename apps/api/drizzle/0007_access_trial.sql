CREATE TABLE `phone_verifications` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`phone` varchar(20) NOT NULL,
	`code_hash` char(64) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `phone_verifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `subscriptions` MODIFY COLUMN `plan_id` char(36);--> statement-breakpoint
ALTER TABLE `payments` ADD `user_id` char(36) NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `user_id` char(36) NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `created_by_id` char(36);--> statement-breakpoint
ALTER TABLE `users` ADD `phone_verified_at` datetime(3);--> statement-breakpoint
ALTER TABLE `users` ADD `access_status` enum('phone_required','trial','active','expired','suspended') DEFAULT 'phone_required' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `trial_ends_at` datetime(3);--> statement-breakpoint
ALTER TABLE `users` ADD `paid_until` datetime(3);--> statement-breakpoint
ALTER TABLE `users` ADD `suspended_at` datetime(3);--> statement-breakpoint
ALTER TABLE `phone_verifications` ADD CONSTRAINT `phone_verifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `phone_verifications_user_idx` ON `phone_verifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `phone_verifications_phone_idx` ON `phone_verifications` (`phone`);--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `payments_user_idx` ON `payments` (`user_id`);--> statement-breakpoint
CREATE INDEX `subscriptions_user_idx` ON `subscriptions` (`user_id`);