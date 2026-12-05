// Small independently attributed Forever catalog. Not a complete recipe database.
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
      learn_skill: null,
      fees: null,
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
  function route(recipe, start, target, member, quotes = []) {
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(target) ||
      target <= start ||
      start < (recipe.model_start ?? recipe.orange) ||
      target > recipe.grey
    )
      return null;
    const profession = member?.primary_professions?.find((p) => p.id === 164 || p.name === "Blacksmithing");
    const known = !!profession?.recipes?.some((r) => r.id === recipe.id);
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
      output: crafts * recipe.yield,
      known,
      prerequisite,
      materials,
      materials_copper: materialsCost,
      fees_copper: known ? 0 : null,
      total_copper: prerequisite ? materialsCost : null,
    };
  }
  return {
    recipes,
    route,
    source,
    coverage: { profession_id: 164, start: 95, end: 155 },
    chance_model:
      "Linear estimate between yellow and grey; not a verified Blizzard probability. Integer quantities round expected crafts up; no success guarantee.",
  };
})();
if (typeof module !== "undefined") module.exports = MagazGrowth;
