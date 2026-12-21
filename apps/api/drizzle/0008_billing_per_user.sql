ALTER TABLE `payments` DROP FOREIGN KEY `payments_organization_id_organizations_id_fk`;
--> statement-breakpoint
ALTER TABLE `subscriptions` DROP FOREIGN KEY `subscriptions_organization_id_organizations_id_fk`;
--> statement-breakpoint
DROP INDEX `payments_org_idx` ON `payments`;--> statement-breakpoint
DROP INDEX `subscriptions_org_idx` ON `subscriptions`;--> statement-breakpoint
ALTER TABLE `payments` DROP COLUMN `organization_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` DROP COLUMN `organization_id`;