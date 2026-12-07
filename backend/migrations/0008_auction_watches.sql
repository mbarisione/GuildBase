CREATE TABLE auction_watches (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL CHECK(item_id > 0),
  target_copper INTEGER NOT NULL CHECK(target_copper >= 0),
  operator TEXT NOT NULL CHECK(operator IN ('gte','lte')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  last_price_copper INTEGER,
  last_observed_at TEXT,
  triggered_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(account_id, item_id)
);
CREATE INDEX auction_watches_active ON auction_watches(enabled, item_id);
CREATE TABLE auction_alert_outbox (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES auction_watches(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL,
  item_name TEXT NOT NULL,
  operator TEXT NOT NULL CHECK(operator IN ('gte','lte')),
  target_copper INTEGER NOT NULL,
  observed_copper INTEGER NOT NULL,
  observed_at TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','sending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX auction_alert_pending ON auction_alert_outbox(state, next_at);
