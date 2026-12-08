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
function validatePartition(kind, id, value) {
  if (kind === "professions") {
    assert.equal(value.profession_id, Number(id), "Wrong profession partition");
    const ids = new Set(),
      eligible = new Map();
    for (const recipe of value.recipes) {
      assert.ok(Number.isInteger(recipe.id) && recipe.id > 0 && !ids.has(recipe.id), "Duplicate/invalid API recipe ID");
      ids.add(recipe.id);
      if (!recipe.planner_eligible) continue;
      assert.equal(recipe.profession_id, Number(id));
      assert.ok(["derived_exact", "explicit_reference", "derived_effect_exact"].includes(recipe.mapping));
      assert.ok(Number.isInteger(recipe.spell_id) && recipe.spell_id > 0);
      if (recipe.output?.kind === "enchantment") {
        assert.equal(recipe.profession_id, 333);
        assert.equal(recipe.output.effect_spell_id, recipe.spell_id);
        assert.equal(recipe.item_id, null);
        assert.equal(recipe.yield, null);
      } else
        assert.ok(Number.isSafeInteger(recipe.yield) && recipe.yield > 0, "Unknown output cannot be planner eligible");
      assert.ok(
        recipe.model_start >= 1 &&
          recipe.model_start <= recipe.yellow &&
          recipe.yellow <= recipe.green &&
          recipe.green < recipe.grey,
      );
      assert.ok(
        recipe.materials.length &&
          recipe.materials.every(
            (m) => Number.isInteger(m.id) && m.id > 0 && Number.isInteger(m.quantity) && m.quantity > 0,
          ),
      );
      eligible.set(recipe.id, recipe);
    }
    for (const [bin, references] of Object.entries(value.skill_index))
      for (const rid of references) {
        const recipe = eligible.get(rid);
        assert.ok(recipe && recipe.model_start < Number(bin) + 10 && recipe.grey > Number(bin), "Invalid skill index");
      }
  } else {
    assert.equal(value.id, id, "Wrong dungeon partition");
    const ids = new Set();
    for (const quest of value.quests) {
      assert.ok(Number.isInteger(quest.id) && !ids.has(quest.id));
      ids.add(quest.id);
      assert.ok(["Alliance", "Horde", "Both"].includes(quest.faction));
    }
    const grouped = new Set();
    for (const group of value.quest_groups || []) {
      assert.ok(group.id && group.name && group.faction_verified === true);
      assert.ok(["Alliance", "Horde", "Both"].includes(group.faction));
      for (const qid of group.quest_ids) {
        assert.ok(ids.has(qid) && !grouped.has(qid), "Invalid or repeated curated chain membership");
        grouped.add(qid);
      }
    }
    for (const drop of value.drops || []) {
      assert.ok(
        value.bosses.some((b) => b.npc_id === drop.npc_id),
        "Unresolved drop NPC",
      );
      assert.ok(Number.isInteger(drop.item_id) && drop.item_id > 0);
      if (drop.quest_id !== null) assert.ok(ids.has(drop.quest_id), "Unresolved drop quest");
    }
  }
}
function referencePartitions(outputDir = null) {
  const base = path.join(root, "reference"),
    file = path.join(base, "manifest.json");
  if (!fs.existsSync(file)) return null;
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  const result = {
    sources: structuredClone(manifest.sources),
    blizzard: manifest.blizzard || null,
    verified_overrides: manifest.verified_overrides || null,
    archive: manifest.archive || null,
    professions: {},
    dungeons: {},
  };
  for (const [id, source] of Object.entries(result.sources)) {
    const notice = fs.readFileSync(path.join(base, "licenses", source.notice_file || id + "-MIT.txt")),
      name = `license-${id}.${hash(notice)}.txt`;
    source.license_path = "data/reference/" + name;
    if (outputDir) {
      fs.mkdirSync(path.join(outputDir, "reference"), { recursive: true });
      fs.writeFileSync(path.join(outputDir, "reference", name), notice);
    }
  }
  const npcs = JSON.parse(fs.readFileSync(path.join(base, "npcs.json"), "utf8"));
  for (const [kind, folder] of [
    ["professions", "professions"],
    ["dungeons", "dungeons"],
  ])
    for (const [id, info] of Object.entries(manifest[kind])) {
      const value = JSON.parse(fs.readFileSync(path.join(base, folder, id + ".json"), "utf8"));
      validatePartition(kind, id, value);
      if (kind === "dungeons") {
        const ids = new Set([
          ...value.bosses.map((b) => b.npc_id),
          ...value.quests.flatMap((q) => [...q.pickup_npc_ids, ...(q.turnin_npc_ids || [])]),
          ...(value.quest_groups || [])
            .flatMap((q) => [q.pickup?.id, q.dungeon_pickup?.id, q.turnin?.id])
            .filter(Boolean),
        ]);
        value.npcs = Object.fromEntries([...ids].filter((id) => npcs[id]).map((id) => [id, npcs[id]]));
      }
      const bytes = JSON.stringify(value),
        stamp = hash(bytes),
        name = `${kind === "professions" ? "profession" : "dungeon"}-${id}.${stamp}.json`;
      if (outputDir) {
        fs.mkdirSync(path.join(outputDir, "reference"), { recursive: true });
        fs.writeFileSync(path.join(outputDir, "reference", name), bytes);
      }
      result[kind][id] = { ...info, path: "data/reference/" + name, bytes: Buffer.byteLength(bytes) };
    }
  return result;
}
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
  const coverage = dungeons.dungeons.map((d) => {
    const retained = g.links[d.id] || {},
      file = path.join(root, "reference/dungeons", d.id + ".json"),
      imported = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {},
      retainedIds = new Set((retained.quests || []).flatMap((q) => q.quest_ids || [])),
      questIds = new Set([...retainedIds, ...(imported.quests || []).map((q) => q.id)]),
      bosses = [...(retained.bosses || [])];
    for (const boss of imported.bosses || [])
      if (
        !bosses.some(
          (b) => b.npc_id === boss.npc_id || (b.url || b.npc_url || "").includes("/npcs/" + boss.npc_id + "/"),
        )
      )
        bosses.push(boss);
    return {
      id: d.id,
      name: d.name,
      range: d.recommended_min && d.recommended_max ? "verified" : "unverified",
      bosses: bosses.length,
      quests: questIds.size,
      retained_bosses: (retained.bosses || []).length,
      retained_quest_rows: (retained.quests || []).length,
      imported_bosses: (imported.bosses || []).length,
      imported_quests: (imported.quests || []).length,
      pickups:
        (imported.quests || []).filter((q) => q.pickup_npc_ids?.length).length || (g.dungeons[d.id] || []).length,
      turnins: (imported.quests || []).some((q) => q.turnin_npc_ids?.length) ? "partial_verified" : "unverified",
      drops: (g.drops || []).filter((x) => x.dungeon_id === d.id).length + (imported.drops || []).length,
      shared_scope: imported.shared_instance_scope || [],
      completeness: "partial",
      source: d.source,
    };
  });
  const body = {
    reference: referencePartitions(),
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
  referencePartitions(path.dirname(output));
  fs.writeFileSync(output, JSON.stringify(data));
  console.log(
    JSON.stringify({
      reference_version: data.reference_version,
      dungeons: data.dungeons.length,
      covered_guides: Object.keys(guides.links).length,
      modeled_recipes:
        Object.values(data.reference?.professions || {}).reduce((n, p) => n + p.eligible, 0) || growth.recipes.length,
      compatibility_recipes: growth.recipes.length,
      reference_recipes: Object.values(data.reference?.professions || {}).reduce((n, p) => n + p.records, 0),
      reported_drops: data.drops.length,
      coverage: "partial",
    }),
  );
}
module.exports = { buildCatalog, hash, referencePartitions, validatePartition };
