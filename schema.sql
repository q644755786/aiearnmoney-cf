-- AiEarnMoney (aiearnmoney.vip) — Cloudflare D1 (SQLite) Schema

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  vip_level TEXT NOT NULL DEFAULT 'NORMAL', -- NORMAL | VIP
  vip_expire_at TEXT DEFAULT NULL,          -- ISO date or '9999-12-31T23:59:59Z' for permanent
  role TEXT NOT NULL DEFAULT 'USER',        -- USER | ADMIN
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  detail_content TEXT DEFAULT '',           -- 详情页完整项目介绍（支持多行/段落）
  cover_gradient_idx INTEGER NOT NULL DEFAULT 0,
  price REAL NOT NULL DEFAULT 9.9,
  is_vip_free INTEGER NOT NULL DEFAULT 1,   -- 1 = VIP 专属下载, 0 = 非VIP免费下载
  is_featured INTEGER NOT NULL DEFAULT 0,   -- 1 = 精选
  featured_type TEXT NOT NULL DEFAULT 'NONE', -- NONE | BIG | SMALL
  pan_type TEXT NOT NULL DEFAULT '百度网盘', -- 百度网盘 | 夸克网盘 | 阿里云盘 | 123云盘 | 其他
  pan_url TEXT DEFAULT '',
  pan_code TEXT DEFAULT '',
  author TEXT NOT NULL DEFAULT 'AiEarnMoney',
  view_count INTEGER NOT NULL DEFAULT 0,
  unlock_count INTEGER NOT NULL DEFAULT 0,  -- 网盘链接提取/点击次数
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS redeem_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  plan_name TEXT NOT NULL DEFAULT '永久VIP',
  duration_days INTEGER NOT NULL DEFAULT 0, -- 0 = 永久
  amount REAL NOT NULL DEFAULT 99,          -- 卡密对应充值金额（统计用）
  used_by INTEGER DEFAULT NULL,
  used_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (used_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS resource_unlocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  user_id INTEGER DEFAULT NULL,
  action TEXT NOT NULL DEFAULT 'UNLOCK',    -- UNLOCK | CLICK
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS site_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,                        -- YYYY-MM-DD (UTC+8)
  visitor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(day, visitor_id)
);

CREATE TABLE IF NOT EXISTS daily_stats (
  day TEXT PRIMARY KEY,                     -- YYYY-MM-DD (UTC+8)
  pv INTEGER NOT NULL DEFAULT 0,
  uv INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_courses_category ON courses(category_id);
CREATE INDEX IF NOT EXISTS idx_courses_featured ON courses(is_featured, featured_type);
CREATE INDEX IF NOT EXISTS idx_redeem_codes_code ON redeem_codes(code);
CREATE INDEX IF NOT EXISTS idx_resource_unlocks_course ON resource_unlocks(course_id);
CREATE INDEX IF NOT EXISTS idx_resource_unlocks_created ON resource_unlocks(created_at);
CREATE INDEX IF NOT EXISTS idx_site_visits_day ON site_visits(day);
