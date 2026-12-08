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
// Versioned Forever dungeon records; partial coverage is explicit.
MagazGuides.links = {
  "the-deadmines": {
    source: "https://questing.wiki/wow-forever/dungeons/deadmines/",
    dungeon_url: "https://questing.wiki/wow-forever/dungeons/deadmines/",
    checked_at: "2026-12-07",
    partial: true,
    bosses: [
      {
        name: "Brainwashed Noble",
        url: "https://questing.wiki/wow-forever/npcs/596/",
        optional: true,
      },
      {
        name: "Foreman Thistlenettle",
        url: "https://questing.wiki/wow-forever/npcs/626/",
        optional: true,
      },
      {
        name: "Marisa du'Paige",
        url: "https://questing.wiki/wow-forever/npcs/599/",
        optional: true,
      },
      {
        name: "Miner Johnson",
        url: "https://questing.wiki/wow-forever/npcs/3586/",
        optional: true,
      },
      {
        name: "Rhahk'Zor",
        url: "https://questing.wiki/wow-forever/npcs/644/",
        optional: false,
      },
      {
        name: "Sneed's Shredder",
        url: "https://questing.wiki/wow-forever/npcs/642/",
        optional: false,
      },
      {
        name: "Sneed",
        url: "https://questing.wiki/wow-forever/npcs/643/",
        optional: false,
      },
      {
        name: "Gilnid",
        url: "https://questing.wiki/wow-forever/npcs/1763/",
        optional: false,
      },
      {
        name: "Mr. Smite",
        url: "https://questing.wiki/wow-forever/npcs/646/",
        optional: false,
      },
      {
        name: "Captain Greenskin",
        url: "https://questing.wiki/wow-forever/npcs/647/",
        optional: false,
      },
      {
        name: "Edwin VanCleef",
        url: "https://questing.wiki/wow-forever/npcs/639/",
        optional: false,
      },
      {
        name: "Cookie",
        url: "https://questing.wiki/wow-forever/npcs/645/",
        optional: false,
      },
    ],
    quests: [
      {
        name: "The Defias Brotherhood",
        quest_ids: [65, 132, 135, 141, 142, 155, 166],
        series_url: "https://questing.wiki/wow-forever/quests/series/65/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/65/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/65/",
      },
      {
        name: "Collecting Memories",
        quest_ids: [168],
        url: "https://questing.wiki/wow-forever/quests/168/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/168/",
      },
      {
        name: "Oh Brother...",
        quest_ids: [167],
        url: "https://questing.wiki/wow-forever/quests/167/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/167/",
      },
      {
        name: "Underground Assault",
        quest_ids: [2041, 2040],
        series_url: "https://questing.wiki/wow-forever/quests/series/2041/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/2041/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/2041/",
      },
      {
        name: "The Unsent Letter",
        quest_ids: [373],
        series_url: "https://questing.wiki/wow-forever/quests/series/373/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/373/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/373/",
      },
      {
        name: "Red Silk Bandanas",
        quest_ids: [214],
        url: "https://questing.wiki/wow-forever/quests/214/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/214/",
      },
      {
        name: "The Test of Righteousness",
        quest_ids: [1651, 1652, 1653, 1654, 1806],
        series_url: "https://questing.wiki/wow-forever/quests/series/1651/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/1651/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/1651/",
      },
      {
        name: "Destruction in Deadmines",
        first_quest_url: "https://questing.wiki/wow-forever/quests/92753/",
        quest_ids: [92753, 92819],
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/92753/",
      },
    ],
  },
  "hall-of-thanes": {
    bosses: [
      {
        name: "Durgen Dirgehammer",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "ruins-of-lordaeron": {
    bosses: [
      {
        name: "Rath'mael",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "ragefire-chasm": {
    bosses: [
      {
        name: "Bazzalan",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "wailing-caverns": {
    bosses: [
      {
        name: "Mutanus the Devourer",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "shadowfang-keep": {
    bosses: [
      {
        name: "Archmage Arugal",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "stormwind-stockade": {
    bosses: [
      {
        name: "Bazil Thredd",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "blackfathom-deeps": {
    bosses: [
      {
        name: "Aku'mai",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  gnomeregan: {
    bosses: [
      {
        name: "Mekgineer Thermaplugg",
      },
    ],
    quests: [],
    source: "dungeons.json: verified final_encounters",
    checked_at: "2026-12-07",
  },
  "razorfen-kraul": {
    source: "https://questing.wiki/wow-forever/dungeons/razorfen-kraul/",
    dungeon_url: "https://questing.wiki/wow-forever/dungeons/razorfen-kraul/",
    checked_at: "2026-12-07",
    partial: true,
    bosses: [
      {
        name: "Roogug",
        url: "https://questing.wiki/wow-forever/npcs/6168/",
        optional: false,
      },
      {
        name: "Aggem Thorncurse",
        url: "https://questing.wiki/wow-forever/npcs/4424/",
        optional: false,
      },
      {
        name: "Death Speaker Jargba",
        url: "https://questing.wiki/wow-forever/npcs/4428/",
        optional: false,
      },
      {
        name: "Overlord Ramtusk",
        url: "https://questing.wiki/wow-forever/npcs/4420/",
        optional: false,
      },
      {
        name: "Earthcaller Halmgar",
        url: "https://questing.wiki/wow-forever/npcs/4842/",
        optional: true,
      },
      {
        name: "Blind Hunter",
        url: "https://questing.wiki/wow-forever/npcs/4425/",
        optional: true,
      },
      {
        name: "Agathelos the Raging",
        url: "https://questing.wiki/wow-forever/npcs/4422/",
        optional: false,
      },
      {
        name: "Charlga Razorflank",
        url: "https://questing.wiki/wow-forever/npcs/4421/",
        optional: false,
      },
    ],
    quests: [
      {
        name: "The Crone of the Kraul / Mortality Wanes",
        quest_ids: [1100, 1101, 1142],
        series_url: "https://questing.wiki/wow-forever/quests/series/1100/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/1100/",
        faction: "Alliance",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/1100/",
      },
      {
        name: "Blueleaf Tubers",
        quest_ids: [1221],
        url: "https://questing.wiki/wow-forever/quests/1221/",
        faction: "Both",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/1221/",
      },
      {
        name: "Willix the Importer",
        quest_ids: [1144],
        url: "https://questing.wiki/wow-forever/quests/1144/",
        faction: "Both",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/1144/",
      },
      {
        name: "A Vengeful Fate / Going, Going, Guano!",
        quest_ids: [1102, 1109, 1113],
        series_url: "https://questing.wiki/wow-forever/quests/series/1109/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/1109/",
        faction: "Horde",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/1102/",
      },
      {
        name: "An Unholy Alliance",
        quest_ids: [6522, 6521],
        series_url: "https://questing.wiki/wow-forever/quests/series/6522/",
        first_quest_url: "https://questing.wiki/wow-forever/quests/6522/",
        faction: "Horde",
        faction_verified: true,
        faction_source: "https://questing.wiki/wow-forever/quests/6522/",
      },
    ],
  },
};
// Blizzard game artwork verified against the exact Forever item records.
MagazGuides.item_icons = {
  3486: { url: "assets/game/item-3486.jpg", source: "https://questing.wiki/wow-forever/items/3486/" },
  2838: { url: "assets/game/item-2838.jpg", source: "https://questing.wiki/wow-forever/items/2838/" },
  2850: { url: "assets/game/item-2850.jpg", source: "https://questing.wiki/wow-forever/items/2850/" },
};
// Release-verified reported relationships, not a complete loot table or drop rates.
MagazGuides.drops = [
  { item_id: 2874, name: "An Unsent Letter" },
  { item_id: 10399, name: "Blackened Defias Armor" },
  { item_id: 5193, name: "Cape of the Brotherhood" },
  { item_id: 5202, name: "Corsair's Overshirt" },
  { item_id: 5191, name: "Cruel Barb" },
  { item_id: 3637, name: "Head of VanCleef" },
].map((item) => ({
  ...item,
  npc_id: 639,
  dungeon_id: "the-deadmines",
  reported: true,
  checked_at: "2026-12-07",
  source: "https://questing.wiki/wow-forever/npcs/639/",
}));
if (typeof module !== "undefined") module.exports = MagazGuides;
