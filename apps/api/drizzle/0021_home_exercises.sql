CREATE TABLE `home_exercise_logs` (
	`id` char(36) NOT NULL,
	`exercise_id` char(36) NOT NULL,
	`done_on` varchar(10) NOT NULL,
	`note_enc` text,
	`share_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `home_exercise_logs_id` PRIMARY KEY(`id`),
	CONSTRAINT `home_exercise_logs_day_uq` UNIQUE(`exercise_id`,`done_on`)
);
--> statement-breakpoint
CREATE TABLE `home_exercises` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`goal_id` char(36),
	`title_enc` text NOT NULL,
	`instructions_enc` text,
	`times_per_week` int NOT NULL,
	`status` enum('active','archived') NOT NULL DEFAULT 'active',
	`position` int NOT NULL DEFAULT 0,
	`created_by_id` char(36) NOT NULL,
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `home_exercises_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `share_links` MODIFY COLUMN `kind` enum('report','consent','exercises') NOT NULL;--> statement-breakpoint
ALTER TABLE `home_exercise_logs` ADD CONSTRAINT `home_exercise_logs_exercise_id_home_exercises_id_fk` FOREIGN KEY (`exercise_id`) REFERENCES `home_exercises`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `home_exercises` ADD CONSTRAINT `home_exercises_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `home_exercises` ADD CONSTRAINT `home_exercises_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `home_exercises` ADD CONSTRAINT `home_exercises_goal_id_therapy_goals_id_fk` FOREIGN KEY (`goal_id`) REFERENCES `therapy_goals`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `home_exercises` ADD CONSTRAINT `home_exercises_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `home_exercises_patient_idx` ON `home_exercises` (`patient_id`);