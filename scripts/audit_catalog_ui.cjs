// Inventory the exact partitions, merged guide records and faction selection used by the app.
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.resolve(__dirname, ".."),
  read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
async function inventory() {
  const archive = {
    items: read("reference/archive/items.json"),
    recipes: read("reference/archive/recipes.json"),
    quests: read("reference/archive/quests.json"),
    npcs: read("reference/archive/npcs.json"),
  };
  const reference = require("./reference_catalog.cjs").referencePartitions();
  const context = vm.createContext({
    console,
    URL,
    Date,
    setTimeout,
    clearTimeout,
    AbortSignal,
    module: { exports: {} },
    location: { pathname: "/app/", hash: "#dungeons" },
  });
  vm.runInContext(fs.readFileSync(path.join(root, "web/app.js"), "utf8"), context);
  context.MagazGuides = structuredClone(require("../web/guides.js"));
  vm.runInContext("shared.catalog=" + JSON.stringify({ reference }), context);
  context.fetch = async (url) => {
    const match = Object.entries(reference.dungeons).find(([id, d]) => url.endsWith(d.path));
    if (!match) throw Error("Unexpected nonlocal request " + url);
    return {
      ok: true,
      json: async () => ({ ...read("reference/dungeons/" + match[0] + ".json"), npcs: read("reference/npcs.json") }),
    };
  };
  const partitions = Object.keys(reference.professions).map((id) => read("reference/professions/" + id + ".json"));
  const snapshot = read("dist/data/site.json"),
    craftables = snapshot.craftables || [];
  const icons = { ...snapshot.item_icons, ...context.MagazGuides.item_icons };
  for (const p of partitions)
    for (const [id, m] of Object.entries(p.items || {})) if (m.icon) icons[id] = { url: m.icon.url };
  const dashboard = read("dist/data/dashboard.json");
  if (dashboard.craftable_catalog) {
    const feature = read("dist/" + dashboard.craftable_catalog);
    for (const [id, item] of Object.entries(feature.items || {}))
      if (item.icon?.url) icons[id] = { url: item.icon.url };
  }
  const recipes = partitions.flatMap((p) => p.recipes).filter((r) => r.planner_eligible);
  const useful = (v) => typeof v === "string" && v.trim() && !/^(Item|Recipe|Quest|NPC|Catena di quest) #?\d+/.test(v);
  const records = [],
    gaps = [],
    totals = {};
  function row(type, id, fields, evidence = {}) {
    const facts = { type, id, fields };
    records.push(facts);
    for (const [field, yes] of Object.entries(fields)) {
      const key = type + "." + field,
        stat = (totals[key] ||= { available: 0, total: 0 });
      stat.total++;
      if (yes === null) {
        stat.not_applicable = (stat.not_applicable || 0) + 1;
        continue;
      }
      if (yes) stat.available++;
      else
        gaps.push({
          type,
          id,
          field,
          cause: evidence[field] || "source_evidence",
          detail:
            evidence[field] === "renderer"
              ? "Present in linked reference but not exposed by the primary renderer"
              : evidence[field] === "generated_asset"
                ? "Stable linked record exists but projection omits it"
                : "No verified fact of the required kind; unknown is retained",
        });
    }
  }
  const itemUse = new Map();
  for (const r of recipes) {
    if (r.item_id) itemUse.set(r.item_id, r.name);
    for (const m of r.materials) itemUse.set(m.id, m.name);
  }
  for (const r of craftables) {
    if (r.crafted_item?.id) itemUse.set(r.crafted_item.id, r.crafted_item.name);
    for (const m of r.reagents || []) itemUse.set(m.item_id, m.name);
  }
  for (const [id, name] of itemUse) {
    const source = archive.items[id];
    row(
      "item",
      id,
      { name: !!useful(name), icon: !!icons[id]?.url },
      {
        name: useful(source?.name) ? "generated_asset" : "source_evidence",
        icon: source?.icon ? "generated_asset" : "source_evidence",
      },
    );
  }
  for (const r of recipes) {
    const n = archive.recipes[r.spell_id],
      edges = r.learning_sources || [],
      facts = r.learning || {};
    row(
      "recipe",
      r.id,
      {
        name: !!useful(r.name),
        method: !!facts.method,
        trainer_vendor: ["recipe_item", "quest", "automatic"].includes(facts.method)
          ? null
          : !!(facts.trainer_id || facts.npc_id || facts.vendors?.length),
        provider_name: ["recipe_item", "quest", "automatic"].includes(facts.method)
          ? null
          : !!(
              useful(
                facts.trainer_name ||
                  facts.npc_name ||
                  context.MagazGuides.npcs[facts.trainer_id || facts.npc_id]?.name,
              ) || facts.vendors?.some((v) => useful(v.name))
            ),
        location: ["recipe_item", "quest", "automatic"].includes(facts.method)
          ? null
          : !!(facts.zone || facts.vendors?.some((v) => v.zone)),
        required_skill: Number.isInteger(r.learn_skill),
        base_fee: facts.fee_applicability === "not_applicable" ? null : !!facts.fee_verified,
      },
      Object.fromEntries(
        ["method", "trainer_vendor", "location", "required_skill", "base_fee"].map((k) => [
          k,
          k === "base_fee"
            ? "source_evidence"
            : edges.length ||
                n?.teaching_item_ids?.some((id) => Object.keys(archive.items[id]?.vendor_edges || {}).length)
              ? "renderer"
              : "source_evidence",
        ]),
      ),
    );
  }
  for (const r of craftables)
    row("craftable", r.recipe_id, {
      name: !!useful(r.crafted_item?.name || r.name),
      reagents: (r.reagents || []).every((m) => useful(m.name)),
    });
  const dungeons = [];
  for (const id of Object.keys(reference.dungeons)) {
    await context.loadDungeonReference(id);
    const guide = context.MagazGuides.links[id],
      part = read("reference/dungeons/" + id + ".json");
    const prep = context.preparationQuests(guide);
    dungeons.push({
      id,
      boss_rows: guide.bosses.length,
      quest_rows: guide.quests.length,
      preparation_rows: prep.length,
      shared_wing_scope: part.shared_instance_scope || [],
    });
    for (const b of guide.bosses) {
      const nid = b.npc_id || Number(/\/npcs\/(\d+)/.exec(b.url || b.npc_url || "")?.[1]);
      row("boss", id + ":" + (nid || b.name), { name: !!useful(b.name), link: !!(b.url || b.npc_url) });
    }
    for (const q of guide.quests) {
      const ids = q.quest_ids || [q.id],
        raw = part.quests.filter((r) => ids.includes(r.id));
      row(
        "quest",
        id + ":" + ids.join(","),
        {
          name: !!useful(q.name),
          link: !!(q.url || q.first_quest_url || q.series_url),
          faction: !!q.faction_verified,
          pickup: !!(
            q.pickup?.name ||
            q.pickup_options?.some((v) => v.name) ||
            q.pickup_objects?.some((v) => v.name) ||
            q.pickup_items?.some((v) => v.name) ||
            q.chain_steps?.some(
              (v) =>
                v.pickup_options?.some((n) => n.name) ||
                v.pickup_items?.some((i) => i.name) ||
                v.pickup_objects?.some((i) => i.name),
            )
          ),
          turnin: !!(
            q.turnin?.name ||
            q.turnin_options?.some((v) => v.name) ||
            q.chain_steps?.some((v) => v.turnin_options?.some((n) => n.name))
          ),
          location: !!(
            q.pickup?.zone ||
            q.pickup_options?.some((v) => v.zone) ||
            q.chain_steps?.some((v) => v.pickup_options?.some((n) => n.zone))
          ),
          chain_start: ids.length <= 1 || !!(q.preparation_chain?.length || q.first_quest_url),
        },
        {
          pickup: raw.some((r) => r.pickup_npc_ids?.length) ? "generated_asset" : "source_evidence",
          turnin: raw.some((r) => r.turnin_npc_ids?.length) ? "generated_asset" : "source_evidence",
          location: raw.some((r) => r.pickup_npc_ids?.some((i) => archive.npcs[i]?.locations?.some((l) => l.zone)))
            ? "generated_asset"
            : "source_evidence",
        },
      );
    }
  }
  const metadataConflicts = fs.existsSync(path.join(root, "reference/archive/metadata-conflicts.json"))
    ? read("reference/archive/metadata-conflicts.json")
    : [];
  for (const gap of gaps) {
    gap.applies = "yes";
    if (gap.type === "recipe") {
      const recipe = recipes.find((r) => r.id === gap.id);
      if (!recipe.learning?.method && ["base_fee", "trainer_vendor", "provider_name", "location"].includes(gap.field))
        gap.applies = "undetermined_until_learning_method_is_known";
    }
    if (gap.type === "item" && gap.field === "icon") {
      const conflict = metadataConflicts.find((c) => c.id === gap.id);
      gap.cause = archive.items[gap.id]?.icon ? "generated_asset" : conflict ? "id_mapping" : "source_evidence";
      gap.detail = conflict
        ? `${conflict.reason}: ${conflict.retained} / ${conflict.candidate}`
        : "No usable item icon identifier in the cached Forever metadata or compatible inherited metadata; no per-card lookup is made";
    }
    if (gap.type === "recipe") {
      const r = recipes.find((r) => r.id === gap.id),
        opts = r.learning_options || [],
        native = archive.recipes[r.spell_id];
      gap.spell_id = r.spell_id;
      gap.npc_ids = [...new Set(opts.map((o) => o.npc_id))];
      if (gap.field === "base_fee")
        gap.detail = opts.some((o) => o.costs.some((c) => Number.isSafeInteger(c.copper) && c.standing !== null))
          ? "Only standing-specific observed prices; no verified base fee. Observations remain visible and are not counted as a zero fee"
          : "No verified base price for this learning relationship; unknown remains excluded from the complete total";
      if (gap.field === "method")
        gap.detail = `Native spell ${r.spell_id}: no supported trainer/vendor edge or usable teaching-item/quest relationship${native?.auto_learned ? "; auto flag retained but not interpreted as a free learning event" : ""}`;
      if (gap.field === "required_skill")
        gap.detail = `Native spell ${r.spell_id}: no agreed usable required skill in the retained learning evidence`;
      if (gap.field === "location") {
        gap.cause = "source_evidence";
      }
      if (gap.field === "location")
        gap.detail = `Learning NPCs ${gap.npc_ids.join(",") || "unresolved"}: no named zone available for the selected relationship`;
    }
    if (gap.type === "quest" && ["pickup", "turnin", "location"].includes(gap.field)) {
      gap.cause = "source_evidence";
      gap.detail = `Quest identities ${gap.id.split(":")[1]}: no named ${gap.field} fact available for the visible entry or its retained chain stages; bare NPC/object IDs are not treated as a known location`;
    }
    if (gap.type === "boss" && gap.field === "link")
      gap.detail =
        "No exact NPC URL for this stable identity in the acquired Questing sitemap or existing verified guide";
    if (gap.type === "quest" && gap.field === "link")
      gap.detail =
        "No exact quest URL for the retained entry/chain start in the acquired Questing sitemap or existing verified guide";
  }
  return {
    version: 1,
    base: "4cf8eb6",
    snapshot_sha256: require("node:crypto")
      .createHash("sha256")
      .update(fs.readFileSync(path.join(root, "dist/data/site.json")))
      .digest("hex"),
    scope: {
      planner_recipes: recipes.length,
      craftables: craftables.length,
      items: itemUse.size,
      dungeons: dungeons.length,
    },
    totals,
    dungeons,
    records,
    gaps,
  };
}
if (require.main === module)
  inventory().then((r) => {
    const out = process.argv[2];
    if (!out) throw Error("Explicit output required");
    fs.writeFileSync(out, JSON.stringify(r, null, 2));
    console.log(JSON.stringify({ scope: r.scope, totals: r.totals, gaps: r.gaps.length }));
  });
module.exports = { inventory };
