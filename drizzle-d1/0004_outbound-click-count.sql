CREATE TABLE `outbound_click_count` (
	`partner_id` text NOT NULL,
	`placement` text NOT NULL,
	`day` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`partner_id`, `placement`, `day`)
);
--> statement-breakpoint
CREATE INDEX `outbound_click_count_day_idx` ON `outbound_click_count` (`day`);