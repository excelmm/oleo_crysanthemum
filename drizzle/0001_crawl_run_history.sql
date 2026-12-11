CREATE TABLE IF NOT EXISTS crawl_run_history (
  run_id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  completed INTEGER NOT NULL,
  kind TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crawl_run_history_day_idx ON crawl_run_history(day);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS crawl_seen_first_seen_idx ON crawl_seen(first_seen);
