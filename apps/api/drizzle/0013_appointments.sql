CREATE TABLE `appointments` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`practitioner_id` char(36) NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`duration_minutes` int NOT NULL,
	`kind` enum('assessment','therapy','other') NOT NULL,
	`status` enum('booked','attended','no_show','cancelled') NOT NULL DEFAULT 'booked',
	`note_enc` text,
	`remind` boolean NOT NULL DEFAULT true,
	`reminder_sent_at` datetime(3),
	`reminder_channel` enum('sms','whatsapp'),
	`created_by_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `appointments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_practitioner_id_users_id_fk` FOREIGN KEY (`practitioner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `appointments_org_starts_idx` ON `appointments` (`organization_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `appointments_practitioner_idx` ON `appointments` (`practitioner_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `appointments_patient_idx` ON `appointments` (`patient_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `appointments_reminder_idx` ON `appointments` (`reminder_sent_at`,`starts_at`);