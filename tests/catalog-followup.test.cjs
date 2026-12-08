const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const growth = require("../web/growth.js"),
  partition = require("../reference/professions/333.json"),
  fixture = require("./fixtures/enchanting65-75.json");
const { validatePartition, referencePartitions, buildCatalog } = require("../scripts/reference_catalog.cjs");
const compatibilityRecipes = structuredClone(growth.recipes);
test("verified Wand crosses65-75 only with exact recipe identity and appropriate rank", () => {
  growth.install(partition);
  const member = growth.knowledge(fixture.member, fixture.membership),
    plan = growth.plan(65, 75, member, [], 333);
  assert.deepEqual(plan.gaps, []);
  assert.deepEqual(
    plan.steps.map((s) => s.recipe.id),
    [7999],
  );
  const s = plan.steps[0];
  assert.equal(s.recipe.spell_id, 14293);
  assert.equal(s.recipe.item_id, 11287);
  assert.equal(s.crafts, 10);
  assert.equal(s.output, 10);
  assert.deepEqual(Object.fromEntries(s.materials.map((m) => [m.id, m.total_quantity])), fixture.materials);
  assert.equal(s.total_copper, null);
  assert.equal(s.known, true);
  assert.equal(s.recipe.learning.trainer_name, "Nasalanna Windsinger");
  assert.equal(s.recipe.learning.fee_copper, 50);
  assert.equal(s.recipe.learning.fee_verified, true);
  assert.equal(growth.route(s.recipe, 9, 10, member, []), null);
  const wrong = growth.knowledge(fixture.member, [{ ...fixture.membership[0], recipe_id: 14293 }]);
  assert.equal(growth.route(s.recipe, 65, 75, wrong, []).known, false);
  assert.equal(partition.recipes.find((r) => r.id === 4293).planner_eligible, false);
});
test("curated chain, pickup/turnin/drop references and hashes resolve per feature", () => {
  const d = require("../reference/dungeons/the-drowned-city.json");
  validatePartition("dungeons", d.id, d);
  assert.equal(d.quests.length, 10);
  assert.equal(d.bosses.length, 2);
  assert.equal(d.quest_groups.length, 1);
  assert.equal(d.quest_groups[0].pickup.id, 733);
  assert.equal(d.quest_groups[0].dungeon_pickup.id, 2277);
  assert.equal(d.drops[0].item_id, 276894);
  assert.equal(d.drops[0].quest_id, 97130);
  const descriptor = referencePartitions().dungeons[d.id];
  assert.ok(descriptor.path.startsWith("data/reference/dungeon-the-drowned-city."));
  assert.ok(descriptor.bytes < 16000);
  const coverage = buildCatalog(undefined, undefined, compatibilityRecipes).coverage.find((x) => x.id === d.id);
  assert.equal(coverage.bosses, 2);
  assert.equal(coverage.quests, 10);
  assert.equal(coverage.turnins, "partial_verified");
  assert.equal(coverage.completeness, "partial");
  const bad = structuredClone(d);
  bad.drops[0].quest_id = 999999;
  assert.throws(() => validatePartition("dungeons", bad.id, bad));
});
function app() {
  const c = vm.createContext({
    module: { exports: {} },
    console,
    URL,
    Date,
    setTimeout,
    clearTimeout,
    AbortSignal,
    location: { pathname: "/app/", hash: "#dungeons" },
  });
  vm.runInContext(fs.readFileSync("web/app.js", "utf8"), c);
  c.MagazGuides = structuredClone(require("../web/guides.js"));
  c.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: "",
        children: [],
        dataset: {},
        attributes: {},
        textContent: "",
        append(...xs) {
          this.children.push(...xs);
        },
        setAttribute(k, v) {
          this.attributes[k] = v;
        },
        get classList() {
          return {
            add: (name) => {
              this.className += " " + name;
            },
          };
        },
      };
    },
    createTextNode(text) {
      return { tagName: "#text", textContent: text, children: [] };
    },
  };
  return c;
}
function all(n, p) {
  return [...(p(n) ? [n] : []), ...(n.children || []).flatMap((x) => all(x, p))];
}
test("normal lazy loader and dungeon/preparation renderer retain factual chain and do not fetch external services", async () => {
  const c = app(),
    d = require("../reference/dungeons/the-drowned-city.json");
  let requests = 0;
  c.fetch = async (url) => {
    requests++;
    assert.ok(!/^https?:/.test(url));
    return { ok: true, json: async () => structuredClone({ ...d, npcs: require("../reference/npcs.json") }) };
  };
  vm.runInContext(
    'shared.catalog={reference:{dungeons:{"the-drowned-city":{path:"data/reference/drowned.fixture.json"}}}}',
    c,
  );
  await c.loadDungeonReference("the-drowned-city");
  assert.equal(requests, 1);
  for (const preparation of [false, true]) {
    const rendered = c.questGuide({ id: "the-drowned-city" }, { preparation, skipReference: true });
    const headings = all(rendered, (n) => n.tagName === "H3").map((n) => n.textContent);
    assert.deepEqual(headings, preparation ? ["Quest"] : ["Boss", "Quest"]);
    const rows = all(rendered, (n) => n.tagName === "LI");
    assert.equal(rows.length, preparation ? 4 : 6);
    assert.ok(all(rendered, (n) => n.textContent === "Sergeant Yohwa").length);
    assert.ok(all(rendered, (n) => n.textContent === "Loremaster Dibbs").length);
    assert.ok(
      all(rendered, (n) => n.tagName === "A" && n.href === "https://questing.wiki/wow-forever/quests/203/").length,
    );
    assert.equal(requests, 1);
  }
  await c.loadDungeonReference("the-drowned-city");
  assert.equal(requests, 1);
  assert.equal(c.referenceDestination("https://evil.example/quests/203/"), null);
  assert.equal(
    c.referenceDestination("https://www.forever-xp.com/quests/97130/"),
    "https://www.forever-xp.com/quests/97130/",
  );
});
