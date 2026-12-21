CREATE TABLE `error_events` (
	`id` char(36) NOT NULL,
	`fingerprint` char(64) NOT NULL,
	`source` enum('api','web') NOT NULL,
	`name` varchar(120) NOT NULL,
	`message` varchar(500) NOT NULL,
	`stack` text,
	`route` varchar(300),
	`method` varchar(10),
	`status` int,
	`last_user_id` char(36),
	`last_organization_id` char(36),
	`count` int NOT NULL DEFAULT 1,
	`first_seen_at` datetime(3) NOT NULL,
	`last_seen_at` datetime(3) NOT NULL,
	`last_alert_at` datetime(3),
	`resolved_at` datetime(3),
	CONSTRAINT `error_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `error_events_fingerprint_uq` UNIQUE(`fingerprint`)
);
--> statement-breakpoint
CREATE INDEX `error_events_last_seen_idx` ON `error_events` (`last_seen_at`);