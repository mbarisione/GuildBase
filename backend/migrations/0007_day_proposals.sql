-- Additive: old slot keys, reservations, proposal IDs and Telegram bindings remain unchanged.
CREATE TABLE day_proposals (
 slot TEXT PRIMARY KEY REFERENCES groups(slot) ON DELETE CASCADE,
 departure_day TEXT NOT NULL,
 suggested_time TEXT,
 enrollment_closed INTEGER NOT NULL DEFAULT 0 CHECK(enrollment_closed IN (0,1)),
 expires_at TEXT NOT NULL
);
CREATE INDEX day_proposals_date ON day_proposals(departure_day);
