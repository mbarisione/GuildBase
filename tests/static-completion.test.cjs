const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  crypto = require("node:crypto"),
  { execFileSync } = require("node:child_process");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
test("item ID mappings yield the actual six locally vendored Blizzard images", () => {
  const items = read("reference/items.json"),
    assets = read("docs/game-assets.json").assets;
  for (const [id, name] of [
    [11287, "Lesser Magic Wand"],
    [4470, "Simple Wood"],
    [2841, "Bronze Bar"],
    [10938, "Lesser Magic Essence"],
    [2880, "Weak Flux"],
    [3466, "Strong Flux"],
  ]) {
    assert.equal(items[id].name, name);
    assert.equal(items[id].icon.url, `assets/game/item-${id}.jpg`);
    const blob = fs.readFileSync("web/" + items[id].icon.url);
    assert.equal(blob[0], 255);
    assert.equal(blob[1], 216);
    assert.equal(crypto.createHash("sha256").update(blob).digest("hex"), assets["item-" + id].sha256);
  }
});
test("static metadata never changes recipe ownership identities, yields, thresholds or reagent arithmetic", () => {
  for (const file of fs.readdirSync("reference/professions")) {
    const before = JSON.parse(
        execFileSync("git", ["show", "4cf8eb6:reference/professions/" + file], { encoding: "utf8" }),
      ),
      after = read("reference/professions/" + file);
    for (const old of before.recipes) {
      const current = after.recipes.find((r) => r.id === old.id);
      assert.ok(current);
      for (const field of [
        "id",
        "spell_id",
        "item_id",
        "yield",
        "yield_min",
        "yield_max",
        "model_start",
        "orange",
        "yellow",
        "green",
        "grey",
        "planner_eligible",
      ])
        assert.deepEqual(current[field], old[field], `${old.id} ${field}`);
      assert.deepEqual(
        current.materials.map((m) => [m.id, m.quantity]),
        old.materials.map((m) => [m.id, m.quantity]),
      );
      if (Number.isInteger(old.learn_skill)) assert.equal(current.learn_skill, old.learn_skill);
    }
  }
});
test("known trainer stays named when only standing-specific prices are known", () => {
  const r = read("reference/professions/164.json").recipes.find((r) => r.id === 1868);
  assert.equal(r.learning.method, "trainer");
  assert.ok(r.learning.trainer_name);
  assert.ok(r.learning.zone);
  assert.equal(r.learning.fee_verified, false);
  assert.equal(r.learning.fee_copper, null);
  assert.ok(r.learning_options.some((o) => o.costs.some((c) => Number.isSafeInteger(c.copper) && c.standing !== null)));
  const context = vm.createContext({
    module: { exports: {} },
    URL,
    console,
    setTimeout,
    clearTimeout,
    AbortSignal,
    location: { pathname: "/app/" },
  });
  vm.runInContext(fs.readFileSync("web/app.js", "utf8"), context);
  const cost = context.routeCost([{ recipe: r, materials: [{ copper: 100 }], materials_copper: 100 }], true, []);
  assert.equal(cost.fee_known, false);
  assert.equal(cost.total_copper, null);
});
test("all generated references retain held identities, faction scope and typed exact source links", () => {
  const ench = read("reference/professions/333.json").recipes.find((r) => r.id === 4293);
  assert.equal(ench.spell_id ?? null, null);
  assert.equal(ench.planner_eligible, false);
  for (const file of fs.readdirSync("reference/dungeons")) {
    const d = read("reference/dungeons/" + file);
    for (const [id, b] of Object.entries(d.entities.bosses))
      if (b.npc_url) assert.equal(b.npc_url, `https://questing.wiki/wow-forever/npcs/${id}/`);
    for (const [id, q] of Object.entries(d.entities.quests))
      if (q.url) assert.equal(q.url, `https://questing.wiki/wow-forever/quests/${id}/`);
  }
});
