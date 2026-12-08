# PR #20: checkpoint 2 results, 8 December 2026

Checkpoint 2 implementation and development acquisition only. No deployment, merge, production write or checkpoint 3 acceptance.

## Acquisition
One authorized run: https://github.com/mbarisione/GuildBase/actions/runs/47950101067. **2227 new GETs**, five valid responses reused, **1262.75 seconds**. Request starts limited to at most two/second; 3,500-GET and 40-minute job caps preserved. No redispatch or request retries.

The workflow succeeded, but the catalog is **partial**: 15 isolated transport failures (no HTTP response, recorded as 0) remain. Their endpoints and timestamps are in reference/acquisition-failures.json. The transport subtype was not retained by this run; it must not be reported specifically as a timeout. Valid results and partial state were cached/uploaded. No HTTP 429 was observed. Raw acquisition traversal reported complete; the importer correctly classifies definition availability as partial_sources.

## Recipe reference and planner coverage

| Profession | Imported definitions | Mapped | Planner eligible | Modeled intervals |
| --- | ---: | ---: | ---: | --- |
| First Aid | 32 | 32 | 26 | 1->300 |
| Blacksmithing | 441 | 441 | 291 | 1->300 |
| Leatherworking | 513 | 511 | 335 | 1->300 |
| Alchemy | 181 | 179 | 162 | 1->300 |
| Herbalism | 3 | 3 | 0 | none (non-crafting) |
| Cooking | 125 | 123 | 116 | 1->300 |
| Mining | 17 | 17 | 0 | none (non-crafting) |
| Tailoring | 406 | 405 | 315 | 1->300 |
| Engineering | 244 | 237 | 191 | 1->300 |
| Enchanting | 224 | 54 | 40 | 1->65, 75->300 |
| Fishing | 3 | 3 | 0 | none (non-crafting) |
| Skinning | 3 | 3 | 0 | none (non-crafting) |

**2192 distinct Blizzard recipe definitions; 2007 derived exact crosswalks + 1 preserved explicit reference; 184 rejected/unresolved.** All accepted derived matches are bidirectionally unique exact profession/output/name/reagent matches; they are not official Blizzard spell mappings.

2517 native ability records are retained for offline reconciliation; they are not all imported Blizzard recipes or planner routes. 1476 recipes are planner eligible. Intervals are reference-model coverage, conditional on observed recipe knowledge, current profession rank, learning requirements, and prices; they do not imply every guild character has a complete path.

Output quantities are present for all imported definitions. 7 variable-output recipes are retained but excluded from the fixed-output planner. No quantity defaults to one. Item coverage: 2016 output IDs, 526 reagent IDs, 2381 distinct combined item IDs. Teaching items and native spells remain separate identifiers.

Planner exclusions: {'inherited_never_implemented': 22, 'unsupported_or_no_skillup_band': 386, 'specialization_not_verified': 91, 'reconciliation_rejected': 184, 'noncrafting_profession': 26, 'variable_output': 7}.

Learning requirements, recipe membership and crafting thresholds are distinct facts. Known routes use API recipe IDs. Gathering/passive records do not become routes. Enchanting has a modeled 65->75 gap; all other crafting professions have reference union 1->300. The existing linear probability estimate and upward craft rounding are unchanged.

## Learning coverage

| Profession | Verified learning-rank fields | Captured vendor recipes | Verified copper-fee recipes |
| --- | ---: | ---: | ---: |
| First Aid | 28 | 0 | 0 |
| Blacksmithing | 363 | 64 | 1 |
| Leatherworking | 460 | 83 | 2 |
| Alchemy | 145 | 28 | 0 |
| Herbalism | 3 | 0 | 0 |
| Cooking | 119 | 8 | 2 |
| Mining | 16 | 0 | 0 |
| Tailoring | 341 | 67 | 0 |
| Engineering | 165 | 23 | 0 |
| Enchanting | 42 | 17 | 0 |
| Fishing | 3 | 0 | 0 |
| Skinning | 3 | 0 | 0 |

One verified trainer remains: NPC 5511, Therum Deepforge, Stormwind City, Bronze Shortsword fee 200 copper. Nine captured vendor identities are retained; 5 recipe learning fees have verified copper values. Non-copper vendor costs stay separate; they are not silently treated as zero. Unknown trainer, zone, rank, fee and specialization information remains unknown. Required profession specializations without matching character evidence are excluded from planning.

## Dungeon-by-dungeon coverage

Columns distinguish new ID-based facts from retained named guide rows. Counts for shared wings repeat an explicitly shared instance scope; do not sum these rows as distinct encounters/quests. Missing names keep ID labels, not invented English names.

| Dungeon | Imported encounter pairs | Imported quest IDs | Retained named boss rows | Retained named quest IDs | Scope |
| --- | ---: | ---: | ---: | ---: | --- |
| Hall of Thanes | 4 | 5 | 1 | 0 | dungeon |
| Ruins of Lordaeron | 7 | 15 | 1 | 0 | dungeon |
| Excavation Site: Wetlands | 0 | 0 | 0 | 0 | partial/absent |
| City of Dalaran | 0 | 0 | 0 | 0 | partial/absent |
| The Drowned City | 0 | 0 | 0 | 0 | partial/absent |
| Krol'dok Stronghold | 0 | 0 | 0 | 0 | partial/absent |
| Alcaz Prison | 0 | 0 | 0 | 0 | partial/absent |
| Blackmaw Hold | 0 | 0 | 0 | 0 | partial/absent |
| Shaper's Terrace | 0 | 0 | 0 | 0 | partial/absent |
| Ragefire Chasm | 0 | 8 | 1 | 0 | dungeon |
| Wailing Caverns | 8 | 10 | 1 | 0 | dungeon |
| The Deadmines | 0 | 8 | 12 | 20 | dungeon |
| Shadowfang Keep | 2 | 4 | 1 | 0 | dungeon |
| Stormwind Stockade | 0 | 7 | 1 | 0 | dungeon |
| Blackfathom Deeps | 0 | 14 | 1 | 0 | dungeon |
| Gnomeregan | 5 | 29 | 1 | 0 | dungeon |
| Scarlet Monastery: Graveyard | 0 | 3 | 0 | 0 | shared instance; wing unresolved |
| Scarlet Monastery: Library | 0 | 3 | 0 | 0 | shared instance; wing unresolved |
| Scarlet Monastery: Armory | 0 | 3 | 0 | 0 | shared instance; wing unresolved |
| Scarlet Monastery: Cathedral | 0 | 3 | 0 | 0 | shared instance; wing unresolved |
| Razorfen Kraul | 0 | 6 | 8 | 10 | dungeon |
| Razorfen Downs | 1 | 8 | 0 | 0 | dungeon |
| Uldaman | 7 | 32 | 0 | 0 | dungeon |
| Zul'Farrak | 6 | 11 | 0 | 0 | dungeon |
| Maraudon | 8 | 11 | 0 | 0 | dungeon |
| The Temple of Atal'Hakkar | 1 | 20 | 0 | 0 | dungeon |
| Blackrock Depths | 19 | 63 | 0 | 0 | dungeon |
| Lower Blackrock Spire | 9 | 59 | 0 | 0 | shared instance; wing unresolved |
| Upper Blackrock Spire | 9 | 59 | 0 | 0 | shared instance; wing unresolved |
| Scholomance | 0 | 37 | 0 | 0 | dungeon |
| Stratholme: Live | 11 | 22 | 0 | 0 | shared instance; wing unresolved |
| Stratholme: Dead | 11 | 22 | 0 | 0 | shared instance; wing unresolved |
| Dire Maul: East | 16 | 35 | 0 | 0 | shared instance; wing unresolved |
| Dire Maul: North | 16 | 35 | 0 | 0 | shared instance; wing unresolved |
| Dire Maul: West | 16 | 35 | 0 | 0 | shared instance; wing unresolved |

Distinct imported facts: **104 encounter/NPC pairs, 407 quest IDs, 254 prerequisite edges, 444 NPC identities, 170 NPCs with explicit pickup coordinates**. 141 NPC containers are retained without claiming they are bosses. Instance entrances are never substituted for NPC coordinates.

The 28 independently captured quest supplement entries are unassigned to dungeons. The imported dungeon archive supplies IDs/relationships rather than offline English quest/boss name tables, so no additional verified English dungeon names are claimed. Existing names and accepted Questing.wiki links are preserved. Generated ID links have unverified destination status. Turn-in NPC/location completeness is not established.

Seven newer Forever dungeons remain without additional source coverage: Excavation Site: Wetlands, City of Dalaran, The Drowned City, Krol'dok Stronghold, Alcaz Prison, Blackmaw Hold and Shaper's Terrace. No claim of complete 35-dungeon guides is made.

## Provenance and rights exclusions

The Classic baseline/Forever overlay is implemented: compatible inherited records are usable, explicit Forever source corrections win, and origin/conflict/unknown state is retained. Specific exclusions are independent of Classic provenance: emulator-derived LibProfessionDB Sources/SourceNames and borrowed learning-rank fields, plus the unresolved upstream inherited EverythingQuests dump. AllTheThings MIT factual curation, native LibProfessionDB core/captured vendors/attributed hidden IDs and the isolated capture supplement are used with notices. Descriptive lore, callbacks, artwork and addon libraries are excluded. This records the grants/provenance relied on; it is not a blanket legal guarantee for third-party game content.

Exact source versions, archive SHA-256 values, source attributions and normalized notice hashes are in reference/manifest.json and the machine-readable result file. The Blizzard API source namespace is retained separately from LibProfessionDB client build 1.60.1.70938; no ID namespace is conflated.

## Generated transfer footprint

Initial reference index: **37,962 bytes / 6,064 gzip**, raw delta +8,379 bytes from the accepted index. The dashboard observation payload is unchanged; no complete catalog is added to it.

All generated profession/dungeon partitions and notices total **2,175,214 bytes / 164,079 gzip**. These totals are not initial transfer; only the selected profession or opened dungeon is loaded. Hash filenames enable existing browser/in-memory reuse. New artwork: **0 bytes**. Runtime requests for static data remain on the existing app/Pages paths; no external static-data API is called.

| Initial script | Bytes | Delta | Gzip |
| --- | ---: | ---: | ---: |
| web/app.js | 186,805 | +8,000 | 48,349 |
| web/growth.js | 8,991 | +1,975 | 2,905 |

| Feature | Raw min-max | Gzip min-max |
| --- | ---: | ---: |
| professions | 2,893-469,145 | 824-29,356 |
| dungeons | 1,975-32,666 | 594-2,782 |

All per-feature sizes and content hashes are recorded in docs/pr20-reference-results.json. Gzip values are deterministic estimates, not live browser measurements. Full static application/Worker builds and final live performance acceptance remain checkpoint 3 work.

## Focused verification and remaining acceptance

Six acquisition tests, eleven importer tests and fourteen focused JavaScript planner/catalog/guide/static-path tests passed across the final affected checks. Formatting, syntax and whitespace checks passed. Reference-only generation verified hashes, notice bytes, allowlists and repository-relative paths. No full regression suite or browser acceptance was run locally; checkpoint 3 must run them once on this candidate.

Remaining limitations: the 15 unavailable definitions, 184 unresolved/rejected mappings, variable-output planner exclusions, missing specializations, Enchanting gap, missing offline game names/trainer/location/turn-in data, seven newer dungeon gaps and unresolved shared-wing associations. No production or isolated app release has occurred. The field-price-dependent Burro planner selection and live UI behavior remain unverified at this checkpoint.
