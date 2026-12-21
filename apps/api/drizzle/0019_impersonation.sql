CREATE TABLE `impersonations` (
	`id` char(36) NOT NULL,
	`admin_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`reason` varchar(300) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`ended_at` datetime(3),
	`ip` varchar(45),
	`user_agent` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `impersonations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `impersonator_id` char(36);--> statement-breakpoint
ALTER TABLE `impersonations` ADD CONSTRAINT `impersonations_admin_id_users_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `impersonations` ADD CONSTRAINT `impersonations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `impersonations_user_idx` ON `impersonations` (`user_id`,`created_at`);