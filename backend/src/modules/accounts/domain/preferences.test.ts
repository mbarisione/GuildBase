import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../../../shared/domain/app-error.ts";
import { parsePreferences, presentPreferences } from "./preferences.ts";

const valid = { ids: ["1", "2"], mainId: "2", dismissed: false, version: 3 };

const rejects = (body: Record<string, unknown>) =>
  assert.throws(
    () => parsePreferences(body),
    (error: unknown) => error instanceof AppError && error.status === 400 && error.message === "Preferenze non valide.",
  );

test("valid preferences are de-duplicated and an empty main character becomes null", () => {
  assert.deepEqual(parsePreferences({ ...valid, ids: ["1", "2", "1"] }), {
    ids: ["1", "2"],
    mainId: "2",
    dismissed: false,
    version: 3,
  });
  assert.equal(parsePreferences({ ...valid, mainId: null }).mainId, null);
  assert.equal(parsePreferences({ ids: [], dismissed: true, version: 0 }).mainId, null);
  assert.equal(parsePreferences({ ids: [""], mainId: "", dismissed: true, version: 0 }).mainId, null);
});

test("every malformed preference is a 400 with the same message", () => {
  rejects({ ...valid, ids: "1" });
  rejects({ ...valid, ids: Array.from({ length: 31 }, (_, index) => String(index)) });
  rejects({ ...valid, ids: [1] });
  rejects({ ...valid, version: 1.5 });
  rejects({ ...valid, version: "1" });
  rejects({ ...valid, dismissed: 1 });
  rejects({ ...valid, mainId: "9" });
  rejects({ ...valid, mainId: 2 });
  rejects({ ids: ["1"], mainId: "1", version: 0 });
});

test("thirty distinct identifiers are the largest accepted selection, counted after de-duplication", () => {
  const thirty = Array.from({ length: 30 }, (_, index) => String(index));
  assert.equal(parsePreferences({ ids: thirty, dismissed: false, version: 0 }).ids.length, 30);
  assert.equal(parsePreferences({ ids: [...thirty, ...thirty], dismissed: false, version: 0 }).ids.length, 30);
});

test("stored preferences are filtered to the characters still owned", () => {
  const stored = { selected_ids: '["1","2","3"]', main_id: "2", dismissed: 1, version: 4 };
  assert.deepEqual(presentPreferences(stored, ["1", "2"]), {
    ids: ["1", "2"],
    mainId: "2",
    dismissed: true,
    version: 4,
  });
  assert.deepEqual(presentPreferences(stored, ["1"]), { ids: ["1"], mainId: null, dismissed: true, version: 4 });
  assert.deepEqual(presentPreferences(null, ["1"]), { ids: [], mainId: null, dismissed: false, version: 0 });
  assert.deepEqual(presentPreferences({ ...stored, main_id: null, selected_ids: "" }, ["1"]), {
    ids: [],
    mainId: null,
    dismissed: true,
    version: 4,
  });
});
