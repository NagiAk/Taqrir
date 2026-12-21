CREATE TABLE `library_templates` (
	`id` char(36) NOT NULL,
	`template_id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`published_by_id` char(36) NOT NULL,
	`profession` enum('speech_therapy','psychology') NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text,
	`report_language` enum('fr','ar','ary','zgh','en') NOT NULL DEFAULT 'fr',
	`definition` json NOT NULL,
	`source_version` int NOT NULL,
	`author_name` varchar(200),
	`author_title` varchar(160),
	`author_city` varchar(100),
	`based_on_id` char(36),
	`copy_count` int NOT NULL DEFAULT 0,
	`published_at` datetime(3) NOT NULL,
	`withdrawn_at` datetime(3),
	`removed_at` datetime(3),
	`removed_reason` varchar(300),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `library_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `library_templates_template_uq` UNIQUE(`template_id`)
);
--> statement-breakpoint
ALTER TABLE `templates` ADD `copied_from_library_id` char(36);--> statement-breakpoint
ALTER TABLE `library_templates` ADD CONSTRAINT `library_templates_template_id_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `templates`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `library_templates` ADD CONSTRAINT `library_templates_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `library_templates` ADD CONSTRAINT `library_templates_published_by_id_users_id_fk` FOREIGN KEY (`published_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `library_templates_profession_idx` ON `library_templates` (`profession`);