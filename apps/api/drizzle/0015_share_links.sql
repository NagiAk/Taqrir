CREATE TABLE `share_links` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`kind` enum('report','consent') NOT NULL,
	`report_id` char(36),
	`consent_types` json,
	`guardian_id` char(36),
	`token_hash` char(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`open_count` int NOT NULL DEFAULT 0,
	`last_opened_at` datetime(3),
	`failed_attempts` int NOT NULL DEFAULT 0,
	`completed_at` datetime(3),
	`signer_name_enc` varchar(512),
	`signature_enc` mediumtext,
	`created_by_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `share_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `share_links_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
ALTER TABLE `share_links` ADD CONSTRAINT `share_links_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `share_links` ADD CONSTRAINT `share_links_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `share_links` ADD CONSTRAINT `share_links_report_id_reports_id_fk` FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `share_links` ADD CONSTRAINT `share_links_guardian_id_patient_guardians_id_fk` FOREIGN KEY (`guardian_id`) REFERENCES `patient_guardians`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `share_links` ADD CONSTRAINT `share_links_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `share_links_patient_idx` ON `share_links` (`patient_id`,`created_at`);