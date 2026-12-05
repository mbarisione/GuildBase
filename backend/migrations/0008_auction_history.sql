-- Only verified Forever AH house 18 / Blizzard 110 minimum unit buyout observations.
CREATE TABLE auction_history_points (
 item_id INTEGER NOT NULL, observed_at TEXT NOT NULL, copper INTEGER, quantity INTEGER,
 PRIMARY KEY(item_id,observed_at),
 CHECK(copper IS NULL OR (typeof(copper)='integer' AND copper>0)),
 CHECK(quantity IS NULL OR (typeof(quantity)='integer' AND quantity>=0))
);
