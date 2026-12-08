CREATE TABLE collection_job (
 id INTEGER PRIMARY KEY CHECK(id=1), request_id TEXT NOT NULL, run_id TEXT,
 state TEXT NOT NULL CHECK(state IN ('queued','running','succeeded','failed')),
 requested_at TEXT NOT NULL, lease_until INTEGER NOT NULL,
 observed_at TEXT, finished_at TEXT, error TEXT NOT NULL DEFAULT '', retry_at INTEGER NOT NULL DEFAULT 0
);
