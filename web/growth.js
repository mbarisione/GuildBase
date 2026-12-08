// Planner with lazy profession partitions. Four legacy records remain as compatibility fallback only.
const MagazGrowth = (() => {
  const source = "https://bootybaybroker.com/forever/professions/leveling/blacksmithing";
  const recipes = [
    {
      id: 1653,
      item_id: 2850,
      name: "Bronze Shortsword",
      profession_id: 164,
      orange: 95,
      yellow: 125,
      green: 140,
      grey: 155,
      yield: 1,
      trainer_id: 5511,
      learn_skill: 95,
      fees: null,
      spell_id: 2742,
      learning: {
        verified: true,
        method: "trainer",
        trainer_id: 5511,
        zone: "Stormwind City",
        npc_url: "https://questing.wiki/wow-forever/npcs/5511/",
        recipe_url: "https://questing.wiki/wow-forever/professions/blacksmithing/#recipe-2742",
        fee_verified: true,
        fee_copper: 200,
        checked_at: "2026-12-07",
        source: "https://questing.wiki/wow-forever/npcs/5511/training/",
      },
      materials: [
        { id: 2841, name: "Bronze Bar", quantity: 5 },
        { id: 2319, name: "Medium Leather", quantity: 2 },
        { id: 2880, name: "Weak Flux", quantity: 4 },
      ],
      source,
    },
    {
      id: 4847,
      item_id: 7071,
      name: "Iron Buckle",
      profession_id: 164,
      orange: null,
      model_start: 125,
      yellow: 125,
      green: 127,
      grey: 130,
      yield: 2,
      trainer_id: 5511,
      learn_skill: null,
      fees: null,
      materials: [{ id: 3575, name: "Iron Bar", quantity: 1 }],
      source,
    },
  ];
  recipes.push(
    {
      id: 1868,
      item_id: 3486,
      name: "Heavy Grinding Stone",
      profession_id: 164,
      orange: null,
      model_start: 100,
      yellow: 100,
      green: 112,
      grey: 125,
      yield: 1,
      trainer_id: 5511,
      learn_skill: null,
      fees: null,
      materials: [{ id: 2838, name: "Heavy Stone", quantity: 3 }],
      source,
    },
    {
      id: 5341,
      item_id: 7958,
      name: "Bronze Battle Axe",
      profession_id: 164,
      orange: 110,
      model_start: 110,
      yellow: 140,
      green: 155,
      grey: 170,
      yield: 1,
      trainer_id: 5511,
      learn_skill: 110,
      fees: null,
      materials: [
        { id: 2841, name: "Bronze Bar", quantity: 14 },
        { id: 2319, name: "Medium Leather", quantity: 2 },
        { id: 3466, name: "Strong Flux", quantity: 1 },
      ],
      source: "https://guide.wow4ever.se/en/items/7958",
      threshold_source: "https://bindonforever.com/spell/9987",
    },
  );
  // Only the requested profession partition is installed. Index by ten-point bands.
  const indexes = new Map();
  function install(partition) {
    const pid = partition.profession_id;
    if (!Number.isInteger(pid) || !Array.isArray(partition.recipes)) throw Error("Invalid profession reference");
    const rows = partition.recipes.filter((r) => r.profession_id === pid && r.planner_eligible === true);
    recipes.splice(0, recipes.length, ...recipes.filter((r) => r.profession_id !== pid), ...rows);
    if (partition.skill_index) {
      const byId = new Map(rows.map((r) => [r.id, r]));
      indexes.set(
        pid,
        new Map(
          Object.entries(partition.skill_index).map(([bin, ids]) => [
            Number(bin),
            ids.map((id) => byId.get(id)).filter(Boolean),
          ]),
        ),
      );
    } else indexes.delete(pid);
  }
  function range(pid, start, target) {
    if (!indexes.has(pid)) {
      const bins = new Map();
      for (const recipe of recipes.filter((r) => r.profession_id === pid))
        for (
          let bin = Math.floor((recipe.model_start ?? recipe.orange) / 10) * 10;
          bin < Math.min(300, recipe.grey);
          bin += 10
        ) {
          if (!bins.has(bin)) bins.set(bin, []);
          bins.get(bin).push(recipe);
        }
      indexes.set(pid, bins);
    }
    const found = new Map();
    for (let bin = Math.floor(start / 10) * 10; bin < target; bin += 10)
      for (const recipe of indexes.get(pid).get(bin) || [])
        if ((recipe.model_start ?? recipe.orange) < target && recipe.grey > start) found.set(recipe.id, recipe);
    return [...found.values()];
  }
  function route(recipe, start, target, member, quotes = []) {
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(target) ||
      target <= start ||
      start < (recipe.model_start ?? recipe.orange) ||
      target > recipe.grey
    )
      return null;
    const profession = [...(member?.primary_professions || []), ...(member?.secondary_professions || [])].find(
      (p) => p.id === recipe.profession_id,
    );
    const known = !!profession?.recipes?.some((r) => r.id === recipe.id);
    if (!known && Number.isInteger(recipe.learn_skill) && start < recipe.learn_skill) return null;
    let expected = 0,
      guaranteed = true;
    for (let skill = start; skill < target; skill++) {
      const chance = skill < recipe.yellow ? 1 : (recipe.grey - skill) / (recipe.grey - recipe.yellow);
      if (chance <= 0) return null;
      expected += 1 / chance;
      if (skill >= recipe.yellow) guaranteed = false;
    }
    const crafts = Math.ceil(expected - 1e-10),
      materials = recipe.materials.map((m) => {
        const quote = quotes.find((q) => q.id === m.id),
          unit =
            quote?.kind === "listed" && Number.isSafeInteger(quote.copper) && quote.copper > 0 ? quote.copper : null;
        return {
          ...m,
          total_quantity: m.quantity * crafts,
          unit_copper: unit,
          copper: unit === null ? null : unit * m.quantity * crafts,
          observed_at: quote?.observed_at || null,
          stale: !!quote?.stale,
        };
      });
    const materialsCost = materials.every((m) => m.copper !== null)
      ? materials.reduce((sum, m) => sum + m.copper, 0)
      : null;
    const prerequisite = known && Number.isSafeInteger(profession?.max) && profession.max >= target;
    return {
      recipe,
      start,
      target,
      crafts,
      expected,
      guaranteed,
      output: recipe.output?.kind === "enchantment" ? null : crafts * recipe.yield,
      known,
      prerequisite,
      materials,
      materials_copper: materialsCost,
      fees_copper: known ? 0 : null,
      total_copper: prerequisite ? materialsCost : null,
    };
  }
  function knowledge(member, catalog) {
    if (!member) return null;
    const result = { ...member };
    for (const field of ["primary_professions", "secondary_professions"])
      result[field] = (member[field] || []).map((p) => ({
        ...p,
        recipes: (catalog || [])
          .filter((r) => r.profession_id === p.id && r.crafters?.some((c) => String(c.id) === String(member.id)))
          .map((r) => ({ id: r.recipe_id })),
      }));
    return result;
  }
  function plan(start, target, member, quotes = [], professionId = 164) {
    if (!Number.isInteger(start) || !Number.isInteger(target) || target <= start || start < 1 || target > 300)
      return { steps: [], gaps: [], invalid: true };
    const intervals = [];
    for (let skill = start; skill < target; skill++) {
      const available = range(professionId, skill, skill + 1)
        .map((recipe) => route(recipe, skill, skill + 1, member, quotes))
        .filter((r) => r?.known && r.prerequisite);
      available.sort((a, b) => {
        const ac = a.materials_copper === null ? null : (a.materials_copper / a.crafts) * a.expected,
          bc = b.materials_copper === null ? null : (b.materials_copper / b.crafts) * b.expected;
        if (ac !== null && bc !== null) return ac - bc || a.recipe.id - b.recipe.id;
        // Missing prices cannot establish a cheapest route. Prefer higher skill-up
        // probability among known, usable recipes, then a stable recipe ID.
        return a.expected - b.expected || a.recipe.id - b.recipe.id;
      });
      const best = available[0]?.recipe || null,
        last = intervals.at(-1);
      if (last && last.recipe?.id === best?.id) last.to = skill + 1;
      else intervals.push({ recipe: best, from: skill, to: skill + 1 });
    }
    const steps = intervals.filter((i) => i.recipe).map((i) => route(i.recipe, i.from, i.to, member, quotes)),
      gaps = intervals.filter((i) => !i.recipe).map((i) => ({ from: i.from, to: i.to }));
    return {
      steps,
      gaps,
      invalid: false,
      priced: steps.length > 0 && steps.every((r) => r.total_copper !== null),
      total_copper:
        gaps.length || steps.some((r) => r.total_copper === null)
          ? null
          : steps.reduce((n, r) => n + r.total_copper, 0),
    };
  }
  return {
    recipes,
    install,
    range,
    route,
    plan,
    knowledge,
    source,
    coverage: { profession_id: 164, start: 95, end: 170 },
    chance_model:
      "Linear estimate between yellow and grey; not a verified Blizzard probability. Integer quantities round expected crafts up; no success guarantee.",
  };
})();
if (typeof module !== "undefined") module.exports = MagazGrowth;
