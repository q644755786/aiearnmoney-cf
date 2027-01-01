-- AiEarnMoney v2 incremental migration for existing Cloudflare D1 database
-- Run once on remote D1 before deploying the updated worker:
--   npx wrangler d1 execute aiearnmoney-db --remote --file=./migrate_v2.sql

ALTER TABLE courses ADD COLUMN detail_content TEXT DEFAULT '';
ALTER TABLE courses ADD COLUMN unlock_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE redeem_codes ADD COLUMN amount REAL NOT NULL DEFAULT 99;

CREATE TABLE IF NOT EXISTS resource_unlocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  user_id INTEGER DEFAULT NULL,
  action TEXT NOT NULL DEFAULT 'UNLOCK',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS site_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(day, visitor_id)
);

CREATE TABLE IF NOT EXISTS daily_stats (
  day TEXT PRIMARY KEY,
  pv INTEGER NOT NULL DEFAULT 0,
  uv INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_resource_unlocks_course ON resource_unlocks(course_id);
CREATE INDEX IF NOT EXISTS idx_resource_unlocks_created ON resource_unlocks(created_at);
CREATE INDEX IF NOT EXISTS idx_site_visits_day ON site_visits(day);
