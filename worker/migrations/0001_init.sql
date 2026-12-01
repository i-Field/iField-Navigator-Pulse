-- D1 schema for iField Navigator Pulse Telegram Stars (XTR) billing, entitlements & auto-webhook config

CREATE TABLE IF NOT EXISTS users (
  telegram_user_id INTEGER PRIMARY KEY,
  username TEXT,
  pro_expires_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS star_payments (
  telegram_payment_charge_id TEXT PRIMARY KEY,
  telegram_user_id INTEGER NOT NULL,
  payload TEXT NOT NULL,
  total_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'paid',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_star_payments_user
  ON star_payments (telegram_user_id, created_at DESC);
