CREATE TABLE `categories` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`name` varchar(80) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `categories_org_name_uq` UNIQUE(`organization_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `category_members` (
	`category_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`is_lead` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `category_members_uq` UNIQUE(`category_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `patient_categories` (
	`patient_id` char(36) NOT NULL,
	`category_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_categories_uq` UNIQUE(`patient_id`,`category_id`)
);
--> statement-breakpoint
ALTER TABLE `templates` ADD `category_id` char(36);--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `category_members` ADD CONSTRAINT `category_members_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `category_members` ADD CONSTRAINT `category_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_categories` ADD CONSTRAINT `patient_categories_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_categories` ADD CONSTRAINT `patient_categories_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `category_members_user_idx` ON `category_members` (`user_id`);--> statement-breakpoint
CREATE INDEX `patient_categories_category_idx` ON `patient_categories` (`category_id`);--> statement-breakpoint
ALTER TABLE `templates` ADD CONSTRAINT `templates_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE no action ON UPDATE no action;