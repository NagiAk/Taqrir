CREATE TABLE `ai_generations` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`user_id` char(36),
	`session_id` char(36),
	`report_id` char(36),
	`purpose` enum('transcription','field_extraction','report_draft','section_rewrite','translation') NOT NULL,
	`provider` varchar(50) NOT NULL,
	`model` varchar(100) NOT NULL,
	`input_tokens` int,
	`output_tokens` int,
	`audio_seconds` int,
	`latency_ms` int,
	`anonymized` boolean NOT NULL,
	`status` enum('success','error') NOT NULL,
	`error_code` varchar(100),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `ai_generations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `answers` (
	`id` char(36) NOT NULL,
	`session_id` char(36) NOT NULL,
	`field_key` varchar(100) NOT NULL,
	`value` json NOT NULL,
	`source` enum('manual','ai_suggested','ai_accepted','transcript') NOT NULL DEFAULT 'manual',
	`updated_by_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `answers_id` PRIMARY KEY(`id`),
	CONSTRAINT `answers_session_field_uq` UNIQUE(`session_id`,`field_key`)
);
--> statement-breakpoint
CREATE TABLE `assessment_sessions` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`practitioner_id` char(36) NOT NULL,
	`template_version_id` char(36) NOT NULL,
	`kind` enum('initial_assessment','follow_up','reassessment') NOT NULL,
	`status` enum('scheduled','in_progress','completed','cancelled') NOT NULL DEFAULT 'scheduled',
	`spoken_languages` json NOT NULL,
	`report_language` enum('fr','ar','ary','zgh','en') NOT NULL DEFAULT 'fr',
	`occurred_at` datetime(3),
	`duration_minutes` int,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `assessment_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` char(36),
	`user_id` char(36),
	`action` varchar(64) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` varchar(36),
	`ip` varchar(45),
	`user_agent` varchar(255),
	`metadata` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `consents` (
	`id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`type` enum('data_processing','audio_recording','ai_processing') NOT NULL,
	`granted_by` enum('patient','guardian') NOT NULL,
	`guardian_id` char(36),
	`method` enum('paper_signed','in_app_signature','verbal_recorded') NOT NULL,
	`document_key` varchar(255),
	`recorded_by_id` char(36) NOT NULL,
	`granted_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `consents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`role` enum('owner','admin','practitioner','assistant') NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `memberships_id` PRIMARY KEY(`id`),
	CONSTRAINT `memberships_org_user_uq` UNIQUE(`organization_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` char(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`kind` enum('solo_practice','clinic','center','association') NOT NULL,
	`city` varchar(100),
	`country` char(2) NOT NULL DEFAULT 'MA',
	`default_report_language` enum('fr','ar','ary','zgh','en') NOT NULL DEFAULT 'fr',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	CONSTRAINT `organizations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `patient_guardians` (
	`id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`relationship` enum('mother','father','legal_guardian','other') NOT NULL,
	`full_name_enc` varchar(512) NOT NULL,
	`phone_enc` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_guardians_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `patients` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`created_by_id` char(36),
	`first_name_enc` varchar(512) NOT NULL,
	`last_name_enc` varchar(512) NOT NULL,
	`last_name_bidx` char(64) NOT NULL,
	`birth_date_enc` varchar(255),
	`sex` enum('male','female'),
	`phone_enc` varchar(255),
	`email_enc` varchar(512),
	`notes_enc` text,
	`preferred_language` enum('fr','ar','ary','zgh','en'),
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patients_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`subscription_id` char(36),
	`amount_mad_cents` int NOT NULL,
	`method` enum('card_cmi','bank_transfer','cash','cheque') NOT NULL,
	`status` enum('pending','confirmed','failed','refunded') NOT NULL DEFAULT 'pending',
	`reference` varchar(100),
	`proof_key` varchar(255),
	`confirmed_by_id` char(36),
	`paid_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `plans` (
	`id` char(36) NOT NULL,
	`code` varchar(50) NOT NULL,
	`name` varchar(100) NOT NULL,
	`price_mad_cents` int NOT NULL,
	`billing_period` enum('monthly','yearly') NOT NULL,
	`max_practitioners` int NOT NULL,
	`monthly_ai_reports` int NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plans_id` PRIMARY KEY(`id`),
	CONSTRAINT `plans_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `recordings` (
	`id` char(36) NOT NULL,
	`session_id` char(36) NOT NULL,
	`storage_key` varchar(255) NOT NULL,
	`mime_type` varchar(100) NOT NULL,
	`duration_ms` int,
	`size_bytes` bigint,
	`status` enum('uploaded','transcribing','transcribed','failed') NOT NULL DEFAULT 'uploaded',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	CONSTRAINT `recordings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `refresh_tokens` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`token_hash` char(64) NOT NULL,
	`user_agent` varchar(255),
	`ip` varchar(45),
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`replaced_by_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `refresh_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `refresh_tokens_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` char(36) NOT NULL,
	`session_id` char(36) NOT NULL,
	`language` enum('fr','ar','ary','zgh','en') NOT NULL,
	`status` enum('draft','finalized','sent') NOT NULL DEFAULT 'draft',
	`content` json NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`finalized_at` datetime(3),
	`finalized_by_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `reports_id` PRIMARY KEY(`id`),
	CONSTRAINT `reports_session_language_uq` UNIQUE(`session_id`,`language`)
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`plan_id` char(36) NOT NULL,
	`status` enum('trialing','active','past_due','cancelled') NOT NULL,
	`current_period_start` datetime(3) NOT NULL,
	`current_period_end` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subscriptions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `template_versions` (
	`id` char(36) NOT NULL,
	`template_id` char(36) NOT NULL,
	`version` int NOT NULL,
	`definition` json NOT NULL,
	`published_at` datetime(3),
	`created_by_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `template_versions_id` PRIMARY KEY(`id`),
	CONSTRAINT `template_versions_template_version_uq` UNIQUE(`template_id`,`version`)
);
--> statement-breakpoint
CREATE TABLE `templates` (
	`id` char(36) NOT NULL,
	`organization_id` char(36),
	`profession` enum('speech_therapy','psychology') NOT NULL,
	`slug` varchar(120) NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text,
	`report_language` enum('fr','ar','ary','zgh','en') NOT NULL DEFAULT 'fr',
	`status` enum('draft','published','archived') NOT NULL DEFAULT 'draft',
	`created_by_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `templates_org_slug_uq` UNIQUE(`organization_id`,`slug`)
);
--> statement-breakpoint
CREATE TABLE `transcript_segments` (
	`id` char(36) NOT NULL,
	`recording_id` char(36) NOT NULL,
	`position` int NOT NULL,
	`start_ms` int NOT NULL,
	`end_ms` int NOT NULL,
	`speaker` enum('practitioner','patient','guardian','unknown') NOT NULL DEFAULT 'unknown',
	`language` enum('fr','ar','ary','zgh','en'),
	`text_enc` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `transcript_segments_id` PRIMARY KEY(`id`),
	CONSTRAINT `transcript_segments_recording_pos_uq` UNIQUE(`recording_id`,`position`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` char(36) NOT NULL,
	`email` varchar(190) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`first_name` varchar(100) NOT NULL,
	`last_name` varchar(100) NOT NULL,
	`phone` varchar(30),
	`profession` enum('speech_therapy','psychology'),
	`preferred_language` enum('fr','ar','ary','zgh','en') NOT NULL DEFAULT 'fr',
	`two_factor_method` enum('none','totp','email','sms') NOT NULL DEFAULT 'none',
	`totp_secret_enc` varchar(255),
	`is_platform_admin` boolean NOT NULL DEFAULT false,
	`email_verified_at` datetime(3),
	`last_login_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
ALTER TABLE `ai_generations` ADD CONSTRAINT `ai_generations_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_generations` ADD CONSTRAINT `ai_generations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_generations` ADD CONSTRAINT `ai_generations_session_id_assessment_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `assessment_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_generations` ADD CONSTRAINT `ai_generations_report_id_reports_id_fk` FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `answers` ADD CONSTRAINT `answers_session_id_assessment_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `assessment_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `answers` ADD CONSTRAINT `answers_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assessment_sessions` ADD CONSTRAINT `assessment_sessions_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assessment_sessions` ADD CONSTRAINT `assessment_sessions_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assessment_sessions` ADD CONSTRAINT `assessment_sessions_practitioner_id_users_id_fk` FOREIGN KEY (`practitioner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assessment_sessions` ADD CONSTRAINT `assessment_sessions_template_version_id_template_versions_id_fk` FOREIGN KEY (`template_version_id`) REFERENCES `template_versions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_guardian_id_patient_guardians_id_fk` FOREIGN KEY (`guardian_id`) REFERENCES `patient_guardians`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_recorded_by_id_users_id_fk` FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_guardians` ADD CONSTRAINT `patient_guardians_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patients` ADD CONSTRAINT `patients_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patients` ADD CONSTRAINT `patients_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_subscription_id_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_confirmed_by_id_users_id_fk` FOREIGN KEY (`confirmed_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recordings` ADD CONSTRAINT `recordings_session_id_assessment_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `assessment_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reports` ADD CONSTRAINT `reports_session_id_assessment_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `assessment_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reports` ADD CONSTRAINT `reports_finalized_by_id_users_id_fk` FOREIGN KEY (`finalized_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_plan_id_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `template_versions` ADD CONSTRAINT `template_versions_template_id_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `templates`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `template_versions` ADD CONSTRAINT `template_versions_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `templates` ADD CONSTRAINT `templates_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `templates` ADD CONSTRAINT `templates_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transcript_segments` ADD CONSTRAINT `transcript_segments_recording_id_recordings_id_fk` FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ai_generations_org_created_idx` ON `ai_generations` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sessions_org_occurred_idx` ON `assessment_sessions` (`organization_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `sessions_patient_idx` ON `assessment_sessions` (`patient_id`);--> statement-breakpoint
CREATE INDEX `sessions_practitioner_idx` ON `assessment_sessions` (`practitioner_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_org_created_idx` ON `audit_logs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `consents_patient_type_idx` ON `consents` (`patient_id`,`type`);--> statement-breakpoint
CREATE INDEX `patient_guardians_patient_idx` ON `patient_guardians` (`patient_id`);--> statement-breakpoint
CREATE INDEX `patients_org_lastname_idx` ON `patients` (`organization_id`,`last_name_bidx`);--> statement-breakpoint
CREATE INDEX `payments_org_idx` ON `payments` (`organization_id`);--> statement-breakpoint
CREATE INDEX `recordings_session_idx` ON `recordings` (`session_id`);--> statement-breakpoint
CREATE INDEX `refresh_tokens_user_idx` ON `refresh_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `subscriptions_org_idx` ON `subscriptions` (`organization_id`);--> statement-breakpoint
CREATE INDEX `templates_profession_idx` ON `templates` (`profession`,`status`);