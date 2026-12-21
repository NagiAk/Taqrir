CREATE TABLE `goal_scores` (
	`id` char(36) NOT NULL,
	`therapy_session_id` char(36) NOT NULL,
	`goal_id` char(36) NOT NULL,
	`value` int NOT NULL,
	`note_enc` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `goal_scores_id` PRIMARY KEY(`id`),
	CONSTRAINT `goal_scores_session_goal_uq` UNIQUE(`therapy_session_id`,`goal_id`)
);
--> statement-breakpoint
CREATE TABLE `therapy_goals` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`title_enc` text NOT NULL,
	`target_enc` text,
	`scale` enum('percent','level') NOT NULL,
	`status` enum('active','achieved','stopped') NOT NULL DEFAULT 'active',
	`position` int NOT NULL DEFAULT 0,
	`created_by_id` char(36) NOT NULL,
	`closed_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `therapy_goals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `therapy_sessions` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`practitioner_id` char(36) NOT NULL,
	`occurred_at` datetime(3) NOT NULL,
	`duration_minutes` int,
	`attendance` enum('present','excused','absent') NOT NULL DEFAULT 'present',
	`notes_enc` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `therapy_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `goal_scores` ADD CONSTRAINT `goal_scores_therapy_session_id_therapy_sessions_id_fk` FOREIGN KEY (`therapy_session_id`) REFERENCES `therapy_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `goal_scores` ADD CONSTRAINT `goal_scores_goal_id_therapy_goals_id_fk` FOREIGN KEY (`goal_id`) REFERENCES `therapy_goals`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `therapy_goals` ADD CONSTRAINT `therapy_goals_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `therapy_goals` ADD CONSTRAINT `therapy_goals_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `therapy_goals` ADD CONSTRAINT `therapy_goals_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `therapy_sessions` ADD CONSTRAINT `therapy_sessions_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `therapy_sessions` ADD CONSTRAINT `therapy_sessions_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `therapy_sessions` ADD CONSTRAINT `therapy_sessions_practitioner_id_users_id_fk` FOREIGN KEY (`practitioner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `goal_scores_goal_idx` ON `goal_scores` (`goal_id`);--> statement-breakpoint
CREATE INDEX `therapy_goals_patient_idx` ON `therapy_goals` (`patient_id`);--> statement-breakpoint
CREATE INDEX `therapy_sessions_patient_idx` ON `therapy_sessions` (`patient_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `therapy_sessions_org_idx` ON `therapy_sessions` (`organization_id`,`occurred_at`);