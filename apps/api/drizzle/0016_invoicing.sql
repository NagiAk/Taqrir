CREATE TABLE `billing_acts` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`label` varchar(160) NOT NULL,
	`code` varchar(30),
	`price_cents` int NOT NULL,
	`appointment_kind` enum('assessment','therapy','other'),
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `billing_acts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `invoice_counters` (
	`organization_id` char(36) NOT NULL,
	`kind` enum('invoice','receipt') NOT NULL,
	`year` int NOT NULL,
	`last` int NOT NULL DEFAULT 0,
	CONSTRAINT `invoice_counters_key` UNIQUE(`organization_id`,`kind`,`year`)
);
--> statement-breakpoint
CREATE TABLE `invoice_lines` (
	`id` char(36) NOT NULL,
	`invoice_id` char(36) NOT NULL,
	`position` int NOT NULL,
	`act_id` char(36),
	`appointment_id` char(36),
	`performed_on` varchar(10) NOT NULL,
	`label_enc` varchar(512) NOT NULL,
	`code` varchar(30),
	`quantity` int NOT NULL DEFAULT 1,
	`unit_cents` int NOT NULL,
	CONSTRAINT `invoice_lines_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `invoice_payments` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`invoice_id` char(36) NOT NULL,
	`receipt_number` varchar(20) NOT NULL,
	`amount_cents` int NOT NULL,
	`method` enum('cash','cheque','transfer','card') NOT NULL,
	`reference` varchar(80),
	`paid_on` varchar(10) NOT NULL,
	`cancelled_at` datetime(3),
	`created_by_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `invoice_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoice_payments_org_receipt` UNIQUE(`organization_id`,`receipt_number`)
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36),
	`status` enum('draft','issued','cancelled') NOT NULL DEFAULT 'draft',
	`number` varchar(20),
	`issued_at` datetime(3),
	`payer_name_enc` varchar(512),
	`patient_name_enc` varchar(512),
	`practitioner_id` char(36),
	`total_cents` int NOT NULL DEFAULT 0,
	`cancelled_at` datetime(3),
	`cancel_reason` varchar(300),
	`created_by_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoices_org_number` UNIQUE(`organization_id`,`number`)
);
--> statement-breakpoint
ALTER TABLE `organizations` ADD `ice` varchar(15);--> statement-breakpoint
ALTER TABLE `organizations` ADD `tax_id` varchar(20);--> statement-breakpoint
ALTER TABLE `organizations` ADD `professional_tax_id` varchar(20);--> statement-breakpoint
ALTER TABLE `organizations` ADD `invoice_note` varchar(600);--> statement-breakpoint
ALTER TABLE `patients` ADD `insurance_scheme` enum('none','amo_cnss','amo_cnops','mutual','private');--> statement-breakpoint
ALTER TABLE `patients` ADD `insurer_name` varchar(120);--> statement-breakpoint
ALTER TABLE `patients` ADD `insurance_number_enc` varchar(255);--> statement-breakpoint
ALTER TABLE `patients` ADD `insured_name_enc` varchar(512);--> statement-breakpoint
ALTER TABLE `users` ADD `inpe` varchar(20);--> statement-breakpoint
ALTER TABLE `billing_acts` ADD CONSTRAINT `billing_acts_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_counters` ADD CONSTRAINT `invoice_counters_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_act_id_billing_acts_id_fk` FOREIGN KEY (`act_id`) REFERENCES `billing_acts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_appointment_id_appointments_id_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_payments` ADD CONSTRAINT `invoice_payments_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_payments` ADD CONSTRAINT `invoice_payments_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_payments` ADD CONSTRAINT `invoice_payments_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_practitioner_id_users_id_fk` FOREIGN KEY (`practitioner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_created_by_id_users_id_fk` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `billing_acts_org_idx` ON `billing_acts` (`organization_id`);--> statement-breakpoint
CREATE INDEX `invoice_lines_invoice_idx` ON `invoice_lines` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `invoice_lines_appointment_idx` ON `invoice_lines` (`appointment_id`);--> statement-breakpoint
CREATE INDEX `invoice_payments_invoice_idx` ON `invoice_payments` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `invoices_org_issued_idx` ON `invoices` (`organization_id`,`issued_at`);--> statement-breakpoint
CREATE INDEX `invoices_patient_idx` ON `invoices` (`patient_id`);