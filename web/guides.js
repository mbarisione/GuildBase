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
if (typeof module !== "undefined") module.exports = MagazGuides;
