const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const growth = require("../web/growth.js"),
  fixture = require("./fixtures/reference-growth.json");
const partition = JSON.parse(fs.readFileSync("reference/professions/164.json", "utf8"));
function app() {
  const context = vm.createContext({
    module: { exports: {} },
    console,
    URL,
    Date,
    setTimeout,
    clearTimeout,
    AbortSignal,
    location: { pathname: "/app/", hash: "#professions/growth" },
  });
  vm.runInContext(fs.readFileSync("web/app.js", "utf8"), context);
  return context;
}
test("frozen API identity and sole-known fixture require Heavy Grinding Stone 114-120", () => {
  growth.install(partition);
  const member = growth.knowledge(fixture.member, fixture.membership),
    heavy = growth.recipes.find((r) => r.id === fixture.expected_recipe_id);
  assert.equal(heavy.spell_id, 3337);
  assert.equal(heavy.item_id, 3486);
  assert.deepEqual(member.primary_professions[0].recipes, [{ id: 1868 }]);
  const plan = growth.plan(114, 120, member, fixture.quotes, 164);
  assert.deepEqual(plan.gaps, []);
  assert.deepEqual(
    plan.steps.map((s) => s.recipe.id),
    [1868],
  );
  let expected = 0;
  for (let skill = 114; skill < 120; skill++) expected += 25 / (125 - skill);
  assert.equal(plan.steps[0].crafts, Math.ceil(expected));
  assert.equal(plan.steps[0].crafts, 19);
  assert.equal(plan.steps[0].materials[0].total_quantity, 57);
  assert.equal(plan.steps[0].total_copper, null);
});
test("Heavy can legitimately lose only when another known recipe has better deterministic inputs", () => {
  const member = growth.knowledge(fixture.member, [
    ...fixture.membership,
    { profession_id: 164, recipe_id: 1653, crafters: [{ id: "2" }] },
  ]);
  const quotes = [
    { id: 2838, copper: 100000, kind: "listed" },
    ...[2841, 2319, 2880].map((id) => ({ id, copper: 1, kind: "listed" })),
  ];
  const plan = growth.plan(114, 120, member, quotes, 164);
  assert.deepEqual(
    plan.steps.map((s) => s.recipe.id),
    [1653],
  );
  assert.equal(plan.steps[0].crafts, 6);
  assert.equal(plan.total_copper, 66);
  const wrong = { primary_professions: [{ id: 164, max: 225, recipes: [{ id: 3337 }] }] };
  assert.equal(
    growth.route(
      growth.recipes.find((r) => r.id === 1868),
      114,
      120,
      wrong,
      [],
    ).known,
    false,
  );
});
test("duplicate final hash events cannot reset the selected planner context; explicit routing still works", () => {
  const c = app();
  c.document = {
    querySelector: () => ({
      hidden: false,
      setAttribute() {},
      removeAttribute() {},
      append() {},
      focus() {},
      blur() {},
    }),
    querySelectorAll: () => [],
    activeElement: null,
  };
  c.window = { scrollTo() {} };
  c.renderCount = 0;
  c.draft = { member: "1" };
  vm.runInContext(
    "dismissCraftableTooltips=()=>{};renderHeader=()=>{};renderGrowth=()=>{renderCount++;draft.member='1'};state.data=null;",
    c,
  );
  vm.runInContext(
    "route({type:'hashchange'});draft={member:'2',profession:164,target:120};route({type:'hashchange'});",
    c,
  );
  assert.equal(c.renderCount, 1);
  assert.equal(c.draft.member, "2");
  assert.equal(c.draft.target, 120);
  vm.runInContext("route();", c);
  assert.equal(c.renderCount, 2);
  c.location.hash = "#professions/rankings";
  vm.runInContext("route({type:'hashchange'});", c);
  assert.equal(vm.runInContext("state.professionPage", c), "rankings");
});
test("a detached account label still originates inside the menu, while an outside click does not", () => {
  const c = app(),
    menu = { classList: { contains: (name) => name === "account-menu" } },
    detached = { closest: () => null, classList: { contains: () => false } };
  c.event = { target: detached, composedPath: () => [detached, menu] };
  assert.equal(vm.runInContext("isAccountMenuClick(event)", c), true);
  assert.equal(c.event.target.closest(".account-menu"), null);
  c.event = { target: detached, composedPath: () => [detached, {}] };
  assert.equal(vm.runInContext("isAccountMenuClick(event)", c), false);
});
