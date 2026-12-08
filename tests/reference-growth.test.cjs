const { test } = require("node:test"),
  assert = require("node:assert/strict");
const growth = require("../web/growth.js");
const recipe = (id, pid) => ({
  id,
  profession_id: pid,
  spell_id: id + 9000,
  item_id: id + 8000,
  name: "Fixture",
  planner_eligible: true,
  model_start: 1,
  orange: 1,
  yellow: 25,
  green: 40,
  grey: 50,
  yield: 2,
  materials: [{ id: 1001, name: "Herb", quantity: 2 }],
});
test("data-driven primary and secondary routes preserve arithmetic and exact API ownership", () => {
  for (const pid of [171, 197, 129, 185]) {
    const id = 10000 + pid;
    growth.install({ profession_id: pid, recipes: [recipe(id, pid)] });
    const field = [129, 185].includes(pid) ? "secondary_professions" : "primary_professions";
    const m = { [field]: [{ id: pid, max: 75, recipes: [{ id }] }] };
    const plan = growth.plan(1, 7, m, [], pid);
    assert.equal(plan.steps.length, 1);
    assert.equal(plan.steps[0].crafts, 6);
    assert.equal(plan.steps[0].output, 12);
    assert.equal(plan.steps[0].materials[0].total_quantity, 12);
    m[field][0].recipes = [{ id: id + 9000 }];
    assert.equal(growth.plan(1, 7, m, [], pid).steps.length, 0);
  }
});
test("profession/skill index excludes unrelated ranges and ineligible entries", () => {
  const first = recipe(20001, 202),
    later = { ...recipe(20002, 202), model_start: 100, orange: 100, yellow: 125, green: 140, grey: 150 };
  growth.install({
    profession_id: 202,
    recipes: [first, later, { ...recipe(20003, 202), planner_eligible: false }],
    skill_index: { 0: [20001], 100: [20002] },
  });
  assert.deepEqual(
    growth.range(202, 1, 7).map((r) => r.id),
    [20001],
  );
  assert.deepEqual(
    growth.range(202, 100, 107).map((r) => r.id),
    [20002],
  );
  assert.deepEqual(growth.range(202, 60, 70), []);
});
test("secondary recipe knowledge comes only from observed stable recipe IDs", () => {
  const m = growth.knowledge({ id: "m", secondary_professions: [{ id: 185, max: 75 }] }, [
    { profession_id: 185, recipe_id: 101, crafters: [{ id: "m" }] },
    { profession_id: 185, recipe_id: 102, crafters: [{ id: "other" }] },
  ]);
  assert.deepEqual(m.secondary_professions[0].recipes, [{ id: 101 }]);
});

test("public partition validation rejects unknown yields and dangling range indexes", () => {
  const { validatePartition } = require("../scripts/reference_catalog.cjs");
  const row = { ...recipe(40001, 171), mapping: "derived_exact" };
  const value = { profession_id: 171, recipes: [row], skill_index: { 0: [40001] } };
  assert.doesNotThrow(() => validatePartition("professions", "171", value));
  assert.throws(() => validatePartition("professions", "171", { ...value, recipes: [{ ...row, yield: null }] }));
  assert.throws(() => validatePartition("professions", "171", { ...value, skill_index: { 0: [999999] } }));
});

test("verified learning skill blocks an unlearned alternative below its requirement", () => {
  const row = { ...recipe(60001, 171), learn_skill: 20 };
  assert.equal(growth.route(row, 1, 7, { primary_professions: [{ id: 171, max: 75, recipes: [] }] }), null);
  assert.ok(growth.route(row, 20, 24, { primary_professions: [{ id: 171, max: 75, recipes: [] }] }));
});
