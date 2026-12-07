const MagazGuides = {
  npcs: {
    5511: {
      id: 5511,
      name: "Therum Deepforge",
      zone: "Stormwind City",
      service: "Blacksmithing",
      source: "https://www.foreverwiki.net/w/Therum_Deepforge/",
    },
  },
  dungeons: {},
};

Object.assign(MagazGuides.npcs, {
  234: { id: 234, name: "Gryan Stoutmantle", zone: "Westfall", source: "https://questing.wiki/wow-forever/npcs/234/" },
  266: {
    id: 266,
    name: "Wiley the Black",
    zone: "Redridge Mountains",
    source: "https://questing.wiki/wow-forever/npcs/266/",
  },
  332: {
    id: 332,
    name: "Master Mathias Shaw",
    zone: "Stormwind City",
    source: "https://questing.wiki/wow-forever/npcs/332/",
  },
  467: { id: 467, name: "The Defias Traitor", zone: "Westfall", source: "https://questing.wiki/wow-forever/npcs/467/" },
});
MagazGuides.dungeons["the-deadmines"] = [
  {
    id: 65,
    name: "The Defias Brotherhood",
    start_npc: 234,
    prerequisite: null,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/65/",
  },
  {
    id: 132,
    name: "The Defias Brotherhood",
    start_npc: 266,
    prerequisite: 65,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/132/",
  },
  {
    id: 135,
    name: "The Defias Brotherhood",
    start_npc: 234,
    prerequisite: 132,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/135/",
  },
  {
    id: 141,
    name: "The Defias Brotherhood",
    start_npc: 332,
    prerequisite: 135,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/141/",
  },
  {
    id: 142,
    name: "The Defias Brotherhood",
    start_npc: 234,
    prerequisite: 141,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/142/",
  },
  {
    id: 155,
    name: "The Defias Brotherhood",
    start_npc: 467,
    prerequisite: 142,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/155/",
  },
  {
    id: 166,
    name: "The Defias Brotherhood",
    start_npc: 234,
    prerequisite: 155,
    faction: "Alliance",
    minimum_level: 14,
    source: "https://questing.wiki/wow-forever/quests/166/",
  },
];
// Verified 2026-12-07 against the Forever dungeon and linked entity records.
// Missing exact pages stay plain text; no runtime wiki or Armory discovery.
MagazGuides.armory = {};
MagazGuides.links = {
  "the-deadmines": {
    source: "https://questing.wiki/wow-forever/dungeons/deadmines/",
    checked_at: "2026-12-07",
    bosses: [
      { name: "Rhahk'Zor", url: "https://questing.wiki/wow-forever/npcs/644/" },
      { name: "Sneed's Shredder" },
      { name: "Sneed", url: "https://questing.wiki/wow-forever/npcs/643/" },
      { name: "Gilnid" },
      { name: "Mr. Smite" },
      { name: "Captain Greenskin" },
      { name: "Edwin VanCleef", url: "https://questing.wiki/wow-forever/npcs/639/" },
      { name: "Cookie" },
    ],
    quests: [
      {
        name: "The Defias Brotherhood",
        series_url: "https://questing.wiki/wow-forever/quests/series/65/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/65/",
      },
    ],
  },
};
Object.assign(MagazGuides.links, {
  "hall-of-thanes": {
    bosses: [{ name: "Durgen Dirgehammer" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "ruins-of-lordaeron": {
    bosses: [{ name: "Rath'mael" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "ragefire-chasm": {
    bosses: [{ name: "Bazzalan" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "wailing-caverns": {
    bosses: [{ name: "Mutanus the Devourer" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "shadowfang-keep": {
    bosses: [{ name: "Archmage Arugal" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "stormwind-stockade": {
    bosses: [{ name: "Bazil Thredd" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "blackfathom-deeps": {
    bosses: [{ name: "Aku'mai" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  gnomeregan: {
    bosses: [{ name: "Mekgineer Thermaplugg" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "razorfen-kraul": {
    bosses: [{ name: "Charlga Razorflank" }],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
});
if (typeof module !== "undefined") module.exports = MagazGuides;
