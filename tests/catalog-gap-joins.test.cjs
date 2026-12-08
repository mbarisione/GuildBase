const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
test("item icon fields join by typed Forever ID independently of display-name spelling", () => {
  const items = read("reference/items.json");
  for (const id of [13503, 4316, 7026]) {
    assert.ok(items[id]?.icon?.url);
    assert.equal(items[id].id, id);
  }
  assert.equal(items[13503].name, "Alchemists' Stone");
  assert.equal(items[13503].icon.name, "inv_misc_orb_02");
});
test("named trainer areas survive unknown coordinates", () => {
  const npcs = read("reference/archive/npcs.json");
  for (const [id, zone] of [
    [8696, "Razorfen Downs"],
    [11073, "Uldaman"],
  ]) {
    const location = npcs[id].locations.find((l) => l.zone === zone);
    assert.ok(location);
    assert.equal(location.x, null);
    assert.equal(location.y, null);
  }
  const recipe = read("reference/professions/185.json").recipes.find((r) => r.id === 7181);
  assert.equal(recipe.learning.zone, "Razorfen Downs");
});
test("only the unflagged cached NPC instruction is admitted; removed candidates stay unresolved", () => {
  const r = read("reference/professions/202.json").recipes.find((r) => r.id === 6939);
  assert.equal(r.spell_id, 12716);
  assert.equal(r.learning.method, "npc_instruction");
  assert.equal(r.learning.npc_id, 8126);
  assert.ok(r.learning.npc_name);
  assert.equal(r.learning.fee_copper, null);
  assert.equal(r.learning.status, "classic_inherited");
  for (const [pid, id] of [
    [165, 12326],
    [197, 12325],
  ])
    assert.equal(
      read(`reference/professions/${pid}.json`).recipes.find((r) => r.id === id).learning?.method,
      undefined,
    );
});
test("non-applicable automatic fees are separate from an unknown payable fee", () => {
  const c = vm.createContext({
    module: { exports: {} },
    URL,
    console,
    setTimeout,
    clearTimeout,
    AbortSignal,
    location: { pathname: "/app/" },
  });
  vm.runInContext(fs.readFileSync("web/app.js", "utf8"), c);
  const recipe = { learning: { method: "automatic", fee_applicability: "not_applicable", fee_copper: null } };
  const step = { recipe, materials: [{ copper: 100 }] };
  let cost = c.routeCost([step], true);
  assert.equal(cost.fee_known, true);
  assert.equal(cost.total_copper, 100);
  assert.equal(recipe.learning.fee_copper, null);
  recipe.learning = { method: "trainer", fee_verified: false, fee_copper: null };
  cost = c.routeCost([step], true);
  assert.equal(cost.fee_known, false);
  assert.equal(cost.total_copper, null);
});
