# PR #20 static reference data: checkpoint 2 stop record

Date: 7 December 2026. Candidate baseline: `35c793e31fe258502589ee5ca3931988f77b5d0b`.

## Outcome

Blocked before public import or planner changes. The owner explicitly required stopping for critical mapping or licensing gaps. Three approved archives were acquired into ignored `artifacts/reference-import/`; zero API index/schema probes were used. Blizzard credential variables were unavailable. No credential recovery was attempted. No production/test deployment, full regression suite, database write or external artwork acquisition occurred. PR #20 remains draft.

## Blocking evidence

- LibProfessionDB records are keyed by native client spell IDs. MAGAZ known recipes use Blizzard Web API recipe IDs. The package supplies no explicit crosswalk. The existing isolated collector cache has 256 recipe-detail entries but retained only crafted-item IDs/names, reagents and check status/timestamps, with neither spell IDs nor output quantities. Names and output-item coincidences were not used to infer ownership. Bronze Shortsword retains its pre-existing explicit recipe 1653 / spell 2742 / output item 2850 association.
- No explicit produced-quantity field was found in the Forever core package. Assuming one output would corrupt material/craft calculations for multi-output recipes. Teaching-item `itemId` is distinct from produced-item `craftedItemId`; neither is a Blizzard recipe ID.
- The package flags borrowed Vanilla `requiredSkill`, source and hidden-recipe information. Its Sources.lua header identifies emulator database inputs. Those fields are not verified Forever observations. No borrowed data was imported.
- EverythingQuests ships a Classic Era base adjusted for Forever plus session supplements. Its generator reads externally supplied `classicQuestDB.lua`, `classicNpcDB.lua`, etc. The archive does not establish a separate redistribution grant for that upstream dump, nor per-record provenance separating inherited facts from Forever observations. Root MIT software licensing alone was not treated as proof of all underlying data rights.
- AllTheThings lacks the proposed `.contrib/.db/forever` source tree, but does contain generated `db/Camelot` records. The package was retained for assessment, not discarded or replaced by another archive. No generated Camelot facts were imported while independent data rights and verification status remain unresolved.

## Acquisition and rights ledger

Exact download URLs, byte lengths, SHA-256 archive and licence hashes, versions, attribution and baseline coverage are in [pr20-reference-checkpoint2.json](pr20-reference-checkpoint2.json). Root project licences are MIT; this is a software-licence observation, not an independent clearance of inherited Blizzard/emulator/database content. No artwork, font, sound, binary add-on or full archive is redistributed by this change.

| Source | Pinned version | Archive bytes | Attribution |
| --- | --- | ---: | --- |
| allthethings | 64b17f0be6d062412de564cd20f739c1241a0743 | 28,642,745 | 2026 AllTheThings WoW Addon |
| everythingquests | 982c5bc6f4a2e43b59ad1e590394ff4bde448af7 | 12,436,950 | 2026 Wheelbarrel00 |
| libprofessiondb | 1.10.1 | 5,898,965 | 2026 Pimptasty |

LibProfessionDB 1.10.1 (CurseForge file 9653856) was downloaded from the public publisher CDN after the publisher download route returned HTTP 403. The two GitHub archives were acquired once each. No additional source archive was acquired. No retry loop was used.

## Source inventory versus imported and eligible records

The following are exact source ability counts, checked against each Forever core file's build/count header (`1.60.1.70938`). Counts were taken only from `lib:LoadCore(...)`, excluding separate enchant definitions. They are not verified obtainable crafting recipes, imports or planner eligibility.

| Profession | ID | Source abilities | New public imports | New planner eligible |
| --- | ---: | ---: | ---: | ---: |
| Firstaid | 129 | 33 | 0 | 0 |
| Blacksmithing | 164 | 512 | 0 | 0 |
| Leatherworking | 165 | 603 | 0 | 0 |
| Alchemy | 171 | 194 | 0 | 0 |
| Herbalism | 182 | 3 | 0 | 0 |
| Cooking | 185 | 133 | 0 | 0 |
| Mining | 186 | 18 | 0 | 0 |
| Tailoring | 197 | 477 | 0 | 0 |
| Engineering | 202 | 275 | 0 | 0 |
| Enchanting | 333 | 262 | 0 | 0 |
| Fishing | 356 | 4 | 0 | 0 |
| Skinning | 393 | 3 | 0 | 0 |
| **Total** | | **2517** | **0** | **0** |

No new bosses, quests, NPCs, trainers, recipes, items or images were published. Gathering and passive abilities were not converted to crafting routes. Source crosswalks supplied: **0/2517**. New verified ID mappings: **0**. All source spell records require an explicit Web API recipe crosswalk before ownership use; the one previously persisted Bronze Shortsword mapping is preserved. Output multiplicities remain unresolved for the newly acquired catalog.

## Existing usable planner and learning coverage

Crescita is unchanged: four modeled Blacksmithing recipes, with modeled union 95 -> 170 (conditional on known recipe, profession rank and valid prices). Other professions have no enabled progression routes. This is not a completed generalized planner.

| Existing recipe ID | Client spell ID persisted | Modeled interval | Verified trainer/fee |
| ---: | ---: | --- | --- |
| 1653 | 2742 | 95 -> 155 | yes |
| 4847 | unknown | 125 -> 130 | unknown |
| 1868 | unknown | 100 -> 125 | unknown |
| 5341 | unknown | 110 -> 170 | unknown |

Existing detailed learning coverage is one verified trainer and fee: Therum Deepforge, NPC 5511, Stormwind City, Bronze Shortsword, 200 copper. Existing guide NPCs: five; ordered chain records: seven. New imported trainer, location, rank requirement and learning-fee coverage: zero. No unknown fee was converted to zero.

## Dungeon-by-dungeon current public coverage

These are unchanged baseline records. Quest counts are grouped display entries, not distinct quest IDs; there are 30 distinct quest IDs across 13 grouped rows. Pickups are explicit ordered chain records. A boss row may be an accepted final-boss record rather than a complete encounter list. Turn-in coverage remains unverified. No dungeon is declared complete.

| Dungeon | Boss rows | Quest groups | Chain/pickup rows | New imports |
| --- | ---: | ---: | ---: | ---: |
| Hall of Thanes | 1 | 0 | 0 | 0 |
| Ruins of Lordaeron | 1 | 0 | 0 | 0 |
| Excavation Site: Wetlands | 0 | 0 | 0 | 0 |
| City of Dalaran | 0 | 0 | 0 | 0 |
| The Drowned City | 0 | 0 | 0 | 0 |
| Krol'dok Stronghold | 0 | 0 | 0 | 0 |
| Alcaz Prison | 0 | 0 | 0 | 0 |
| Blackmaw Hold | 0 | 0 | 0 | 0 |
| Shaper's Terrace | 0 | 0 | 0 | 0 |
| Ragefire Chasm | 1 | 0 | 0 | 0 |
| Wailing Caverns | 1 | 0 | 0 | 0 |
| The Deadmines | 12 | 8 | 7 | 0 |
| Shadowfang Keep | 1 | 0 | 0 | 0 |
| Stormwind Stockade | 1 | 0 | 0 | 0 |
| Blackfathom Deeps | 1 | 0 | 0 | 0 |
| Gnomeregan | 1 | 0 | 0 | 0 |
| Scarlet Monastery: Graveyard | 0 | 0 | 0 | 0 |
| Scarlet Monastery: Library | 0 | 0 | 0 | 0 |
| Scarlet Monastery: Armory | 0 | 0 | 0 | 0 |
| Scarlet Monastery: Cathedral | 0 | 0 | 0 | 0 |
| Razorfen Kraul | 8 | 5 | 0 | 0 |
| Razorfen Downs | 0 | 0 | 0 | 0 |
| Uldaman | 0 | 0 | 0 | 0 |
| Zul'Farrak | 0 | 0 | 0 | 0 |
| Maraudon | 0 | 0 | 0 | 0 |
| The Temple of Atal'Hakkar | 0 | 0 | 0 | 0 |
| Blackrock Depths | 0 | 0 | 0 | 0 |
| Lower Blackrock Spire | 0 | 0 | 0 | 0 |
| Upper Blackrock Spire | 0 | 0 | 0 | 0 |
| Scholomance | 0 | 0 | 0 | 0 |
| Stratholme: Live | 0 | 0 | 0 | 0 |
| Stratholme: Dead | 0 | 0 | 0 | 0 |
| Dire Maul: East | 0 | 0 | 0 | 0 |
| Dire Maul: North | 0 | 0 | 0 | 0 |
| Dire Maul: West | 0 | 0 | 0 | 0 |

## Sizes and focused verification

Public asset growth: **0 bytes**. Existing canonical guides.js: 12,845 bytes; growth.js: 7,016 bytes; compact generated catalog JSON: 29,583 bytes (computed in memory, not a build/deployment). Existing verified game art remains 42 files, including the three existing item icons. Raw archives are ignored analysis artifacts, not web assets.

Focused command: `node --test tests/growth.test.cjs tests/reference-catalog.test.cjs tests/guides.test.cjs` -> **7 passed, 0 failed**. Offline scope/count assertions matched all 12 source profession header counts. No app implementation changed; no new behavior or live API validation is claimed. Full suites, builds, browser acceptance and deployment were deliberately not run at this checkpoint.

## Required owner decision before further work

1. Supply or approve a bulk source with an explicit, semantically verified Blizzard recipe-ID to native spell-ID mapping and actual produced quantities. A credential-enabled API schema inspection or owner-exported client/reference dataset is an option, but availability of these fields is not yet demonstrated. Existing names/item matches will not be used as substitutes.
2. Establish independent redistribution permission/provenance for the upstream quest dump and emulator-derived data, or narrow acquisition to explicitly cleared native Forever facts. Root software and artwork licences must remain separate from imported-data clearance.
3. Approve a revised bounded plan once those prerequisites are available. No further source research, generalized planner implementation or checkpoint 3 work is authorized by this stop record.
