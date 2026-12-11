CREATE TABLE crawl_control (
  id INTEGER PRIMARY KEY CHECK(id=1),
  run_id TEXT, kind TEXT, started INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0, cursor INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'idle',
  lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
  new_count INTEGER NOT NULL DEFAULT 0,
  checked_count INTEGER NOT NULL DEFAULT 0,
  issue_count INTEGER NOT NULL DEFAULT 0,
  daily_slot TEXT, last_completed TEXT
);
--> statement-breakpoint
INSERT INTO crawl_control(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE crawl_source (
  id TEXT PRIMARY KEY,
  company TEXT NOT NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT NOT NULL,
  checked INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  new_count INTEGER NOT NULL,
  initialized INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE crawl_seen (
  key TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  source TEXT NOT NULL,
  type TEXT NOT NULL,
  date_hint TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  discovered INTEGER
);
--> statement-breakpoint
CREATE INDEX crawl_seen_discovered_idx ON crawl_seen(discovered DESC);
--> statement-breakpoint
CREATE INDEX crawl_seen_last_seen_idx ON crawl_seen(last_seen);
