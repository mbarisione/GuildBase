// Build-time validation and projection of the existing canonical feature records.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  guides = require("../web/guides.js"),
  growth = require("../web/growth.js"),
  { ENGLISH_PROFESSIONS } = require("../web/app.js");
const hash = (b) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 12);
function buildCatalog(
  dungeons = JSON.parse(fs.readFileSync(path.join(root, "dungeons.json"))),
  g = guides,
  r = growth.recipes,
) {
  const dungeonIds = new Set(dungeons.dungeons.map((d) => d.id));
  assert.equal(dungeonIds.size, dungeons.dungeons.length, "Duplicate dungeon IDs");
  assert.equal(dungeonIds.size, 35, "All 35 dungeon identities required");
  const ids = new Set(),
    items = new Map();
  for (const recipe of r) {
    assert.ok(Number.isInteger(recipe.id) && !ids.has(recipe.id), "Duplicate recipe ID");
    ids.add(recipe.id);
    assert.ok(recipe.item_id && recipe.source);
    items.set(recipe.item_id, { id: recipe.item_id, name: recipe.name });
    for (const m of recipe.materials) {
      assert.ok(Number.isInteger(m.id) && Number.isInteger(m.quantity) && m.quantity > 0, "Invalid ingredient");
      assert.ok(!items.has(m.id) || items.get(m.id).name === m.name, "Conflicting item name");
      items.set(m.id, { id: m.id, name: m.name });
    }
    if (recipe.learning?.verified) {
      assert.ok(g.npcs[recipe.learning.trainer_id], "Missing trainer");
      assert.ok(recipe.learning.zone && recipe.learning.npc_url);
    }
  }
  for (const [id, guide] of Object.entries(g.links)) {
    assert.ok(dungeonIds.has(id), "Unknown guide dungeon");
    for (const key of ["bosses", "quests"]) {
      const seen = new Set();
      for (const entry of guide[key] || []) {
        const stable = key === "bosses" ? entry.npc_id || entry.name : (entry.quest_ids || []).join(",");
        assert.ok(stable && !seen.has(stable), "Duplicate guide entry");
        seen.add(stable);
        if (key === "quests") {
          assert.ok(entry.quest_ids?.length && entry.quest_ids.every(Number.isInteger), "Missing quest IDs");
          if (entry.first_quest_url) {
            const first = Number(entry.first_quest_url.match(/quests\/(\d+)/)?.[1]);
            assert.ok(entry.quest_ids.includes(first), "Wrong quest-chain entry");
            if (entry.series_url)
              assert.equal(Number(entry.series_url.match(/series\/(\d+)/)?.[1]), first, "Series/entry mismatch");
          }
        }
      }
    }
  }
  for (const [id, chain] of Object.entries(g.dungeons)) {
    assert.ok(dungeonIds.has(id));
    const all = new Set(chain.map((q) => q.id));
    assert.equal(all.size, chain.length, "Duplicate chain ID");
    for (const q of chain) {
      assert.ok(g.npcs[q.start_npc], "Missing pickup NPC");
      assert.ok(!q.prerequisite || all.has(q.prerequisite), "Broken prerequisite");
      let current = q,
        seen = new Set();
      while (current?.prerequisite) {
        assert.ok(!seen.has(current.id), "Cyclic chain");
        seen.add(current.id);
        current = chain.find((x) => x.id === current.prerequisite);
      }
    }
  }
  for (const [id, icon] of Object.entries(g.item_icons)) {
    assert.ok(items.has(Number(id)), "Icon has no scoped item");
    assert.ok(icon.source && /^assets\/game\/item-\d+\.jpg$/.test(icon.url));
    assert.ok(fs.existsSync(path.join(root, "web", icon.url)), "Missing icon asset");
    items.get(Number(id)).icon = icon.url;
  }
  for (const drop of g.drops || []) {
    assert.ok(dungeonIds.has(drop.dungeon_id) && drop.npc_id && drop.item_id && drop.source && drop.reported);
    items.set(drop.item_id, { id: drop.item_id, name: drop.name });
  }
  const coverage = dungeons.dungeons.map((d) => ({
    id: d.id,
    name: d.name,
    range: d.recommended_min && d.recommended_max ? "verified" : "unverified",
    bosses: (g.links[d.id]?.bosses || []).length,
    quests: (g.links[d.id]?.quests || []).length,
    pickups: (g.dungeons[d.id] || []).length,
    turnins: "unverified",
    drops: (g.drops || []).filter((x) => x.dungeon_id === d.id).length,
    completeness: "partial",
    source: d.source,
  }));
  const body = {
    ...dungeons,
    professions: ENGLISH_PROFESSIONS,
    items: [...items.values()],
    recipes: r.map((x) => ({ id: x.id, item_id: x.item_id, source: x.source })),
    drops: g.drops || [],
    features: {
      guides: { path: "guides.js", hash: hash(fs.readFileSync(path.join(root, "web/guides.js"))) },
      growth: { path: "growth.js", hash: hash(fs.readFileSync(path.join(root, "web/growth.js"))) },
    },
    coverage,
    attribution:
      "Blizzard Entertainment; Questing.wiki; existing source records and notices in guides.js, growth.js and dungeons.json. Reported drops, not complete loot tables or rates.",
  };
  body.reference_version = hash(JSON.stringify(body));
  return body;
}
if (require.main === module) {
  const output = process.argv[2];
  if (!output) throw Error("Explicit output required");
  const data = buildCatalog();
  fs.writeFileSync(output, JSON.stringify(data));
  console.log(
    JSON.stringify({
      reference_version: data.reference_version,
      dungeons: data.dungeons.length,
      covered_guides: Object.keys(guides.links).length,
      modeled_recipes: growth.recipes.length,
      reported_drops: data.drops.length,
      coverage: "partial",
    }),
  );
}
module.exports = { buildCatalog, hash };
