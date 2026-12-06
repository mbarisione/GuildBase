CREATE TABLE professions (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE characters (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, class_json TEXT NOT NULL, level INTEGER NOT NULL, details_json TEXT NOT NULL, freshness_json TEXT NOT NULL, dungeon_evidence_json TEXT NOT NULL);
CREATE TABLE character_professions (character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE, profession_id TEXT NOT NULL REFERENCES professions(id), kind TEXT NOT NULL CHECK(kind IN ('primary', 'secondary')), current INTEGER, max INTEGER, observed_at TEXT, PRIMARY KEY(character_id, profession_id, kind));
CREATE TABLE craftables (recipe_id INTEGER PRIMARY KEY, profession_id TEXT NOT NULL REFERENCES professions(id), name TEXT NOT NULL, details_json TEXT NOT NULL);
CREATE TABLE character_craftables (character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE, recipe_id INTEGER NOT NULL REFERENCES craftables(recipe_id) ON DELETE CASCADE, PRIMARY KEY(character_id, recipe_id));
CREATE TABLE equipment_items (item_id INTEGER PRIMARY KEY, name TEXT NOT NULL, details_json TEXT NOT NULL);
CREATE TABLE character_equipment (character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE, slot TEXT NOT NULL, item_id INTEGER NOT NULL REFERENCES equipment_items(item_id), item_level INTEGER, observed_at TEXT, PRIMARY KEY(character_id, slot));
CREATE TABLE collector_metadata (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
