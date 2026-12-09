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
  assert.ok(d.quests.length >= 10);
  assert.ok(d.bosses.length >= 2);
  assert.equal(d.quest_groups.length, 1);
  assert.equal(d.quest_groups[0].pickup.id, 733);
  assert.equal(d.quest_groups[0].dungeon_pickup.id, 2277);
  assert.ok(d.drops.some((x) => x.item_id === 276894 && x.quest_id === 97130));

  const descriptor = referencePartitions().dungeons[d.id];
  assert.ok(descriptor.path.startsWith("data/reference/dungeon-the-drowned-city."));
  assert.ok(Object.keys(d.entities.quests).every((id) => d.quests.some((q) => String(q.id) === id)));
  const coverage = buildCatalog(undefined, undefined, compatibilityRecipes).coverage.find((x) => x.id === d.id);
  assert.ok(coverage.bosses >= 2);
  assert.ok(coverage.quests >= 10);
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
    assert.ok(rows.length >= (preparation ? 4 : 6));
    if (preparation) {
      assert.ok(all(rendered, (n) => n.textContent === "Sergeant Yohwa").length);
      assert.ok(all(rendered, (n) => n.textContent === "Loremaster Dibbs").length);
      assert.ok(all(rendered, (n) => n.tagName === "A" && n.href === "https://questing.wiki/wow-forever/quests/203/").length);
    } else {
      assert.ok(all(rendered, (n) => n.tagName === "A" && n.href?.includes("97130")).length);
      assert.equal(all(rendered, (n) => n.tagName === "A" && n.href?.endsWith("/203/")).length,0);
    }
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

test("all three dungeon views render shared local archive without external lookups", async () => {
  const c = app();
  const requests = [];
  c.fetch = async (url) => {
    requests.push(url);
    assert.ok(!/^https?:/.test(url));
    const id = /dungeon-([a-z-]+)\.fixture/.exec(url)[1];
    return {
      ok: true,
      json: async () => ({ ...require(`../reference/dungeons/${id}.json`), npcs: require("../reference/npcs.json") }),
    };
  };
  const ids = ["the-deadmines", "razorfen-kraul", "the-drowned-city"];
  vm.runInContext(
    `shared.catalog={reference:{dungeons:${JSON.stringify(Object.fromEntries(ids.map((id) => [id, { path: `data/reference/dungeon-${id}.fixture.json` }])))} }}`,
    c,
  );
  for (const id of ids) {
    await c.loadDungeonReference(id);
    const regular = c.questGuide({ id }, { preparation: false, skipReference: true });
    const prep = c.questGuide({ id }, { preparation: true, skipReference: true });
    assert.deepEqual(
      all(regular, (n) => n.tagName === "H3").map((n) => n.textContent),
      ["Boss", "Quest"],
    );
    assert.deepEqual(
      all(prep, (n) => n.tagName === "H3").map((n) => n.textContent),
      ["Quest"],
    );
    assert.ok(all(prep, (n) => n.tagName === "LI").length > 0);
    assert.ok(
      c
        .preparationQuests(c.MagazGuides.links[id])
        .every((q) => q.faction_verified && ["Alliance", "Both"].includes(q.faction)),
    );
    await c.loadDungeonReference(id);
  }
  assert.equal(requests.length, 3);
});

test("non-item enchantments retain API knowledge and cast/reagent arithmetic", () => {
  growth.install(partition);
  const recipe = partition.recipes.find((r) => r.id === 4301);
  assert.equal(recipe.spell_id, 7457);
  assert.equal(recipe.mapping, "derived_effect_exact");
  assert.equal(recipe.output.kind, "enchantment");
  assert.equal(recipe.yield, null);
  const member = { primary_professions: [{ id: 333, max: 150, recipes: [{ id: 4301 }] }] };
  const step = growth.route(recipe, 100, 105, member, []);
  assert.ok(step.known);
  assert.equal(step.crafts, 6);
  assert.equal(step.output, null);
  assert.equal(step.materials[0].total_quantity, 12);
  assert.equal(
    growth.route(recipe, 100, 105, { primary_professions: [{ id: 333, max: 150, recipes: [{ id: 7457 }] }] }, []).known,
    false,
  );
});

test("static learning disclosure survives unavailable prices while fee evidence stays archived", () => {
  const c = app();
  c.coinPrice = (v) => ({ textContent: String(v), children: [] });
  const recipe = partition.recipes.find((r) => r.id === 7999);
  Object.assign(c.MagazGuides.npcs, partition.npcs);
  const reference = c.recipeLearningReference(recipe);
  assert.ok(all(reference, (n) => n.textContent === "Nasalanna Windsinger").length);
  const allText = all(reference, () => true)
    .map((n) => n.textContent)
    .join(" ");
  assert.ok(allText.includes("Zephras Isle"));
  assert.equal(recipe.learning.fee_copper, 50);
  assert.equal(all(reference, (n) => n.className === "learning-fee").length, 0);
  const unknown = structuredClone(recipe);
  unknown.learning_options = [];
  unknown.learning_sources = [
    { npc_id: 257020, observations: [{ requirements: {}, costs: { copper: null }, evidence: { status: "unknown" } }] },
  ];
  assert.ok(all(c.recipeLearningReference(unknown), (n) => n.textContent === "Nasalanna Windsinger").length);
  assert.equal(all(c.recipeLearningReference(unknown), (n) => n.className === "learning-fee").length, 0);
  assert.equal(all(c.recipeLearningReference(unknown), (n) => n.textContent === "Gratuito").length, 0);
});

test("verified trainer links use the same NPC training record without trusting arbitrary source URLs", () => {
  const c = app();
  for (const [pid, id, npc] of [
    [333, 7999, 257020],
    [164, 1653, 5511],
  ]) {
    const facts = require(`../reference/professions/${pid}.json`).recipes.find((r) => r.id === id).learning;
    assert.equal(c.learningTrainerDestination(facts), `https://questing.wiki/wow-forever/npcs/${npc}/training/`);
    for (const source of [
      "https://evil.example/",
      `https://questing.wiki/wow-forever/npcs/${npc + 1}/training/`,
      facts.source + "?redirect=other",
    ])
      assert.equal(c.learningTrainerDestination({ ...facts, source }), facts.npc_url);
    assert.equal(c.learningTrainerDestination({ ...facts, source: undefined }), facts.npc_url);
  }
});
