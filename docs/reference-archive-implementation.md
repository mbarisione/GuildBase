# Offline linked reference archive

Branch: `catalog/followup-enchanting-drowned-city`. Acquisition approval: `804ab4e`.
Application/reference baseline: `73d177c`. Field-test candidate `9265a6c`, PR #20,
production and isolated deployments were not changed. No collector, credentials,
D1 data, Telegram setting, migration or workflow was changed by this task.

## Acquisition and redistribution

Exactly **76 GETs / 113,374,928 bytes / 118 seconds**; zero individual entity reads,
zero new ZIPs, largest file 6,503,231 bytes. All files returned HTTP 200. This is
below 150 GETs, 31 entity reads, 250 MB total, 80 MB/file and 20 minutes. Requests
were paced at one per second. No redispatch or retry was needed. Raw files stay
in ignored `artifacts/reference-archive`; no archive, addon library, artwork,
quest prose or third-party HTML enters the application bundle.

Pins and inputs:

- [NorgannonDB](https://github.com/zmarotrix/NorgannonDB/tree/d3d144a8b2d32ae7fb6a0390141f35b3aa55d216),
  schema 1.9, generated 2026-11-22, interface16001, build1.60.1.
  The compilation declares GPL-3.0. Preserve its full GPL text and source notice:
  Maro, QuestieDB/Questie, pfQuest, CMaNGOS, and DungeonJournal by Exehn1.7.4.
  The publisher reports DungeonJournal permission dated 2026-10-19 with credit;
  the underlying grant was not independently inspected. This is reliance on the
  publisher's licence/permission statements, not legal certainty or a blanket
  licence for Blizzard artwork. Normalized adaptations remain GPL-covered data;
  source, importer and pinned raw URLs are available with this repository.
- [EG Link](https://github.com/JIVESCORP/eg-link-output-wowf/tree/2a8e1ca08a230b202298e07fc6be4247e8e27ec8),
  schema1, product wowf; builds 1.60.1.70938,70959,71037,71091,71139,71309.
  Its data compilation/observations expressly use CC BY4.0: credit
  [Efficient Games](https://efficient.games), retain the licence, identify MAGAZ
  normalization/adaptation. Blizzard retains rights in its game content.
- Cached Blizzard definitions: static-1.60.1_70399-forever-eu, 2,192 responses.
  Cached LibProfessionDB1.10.1/client1.60.1.70938, ATT64b17f0 and EQ982c5bc remain
  pinned by the existing manifest and their exact ZIP SHA-256 values. No new
  ZIP acquisition. Previously excluded emulator Sources/SourceNames remain excluded.

Every raw URL, commit, HTTP status, ETag/Last-Modified (when supplied), size and
SHA-256 is recorded in `reference/archive/manifest.json`. Notices are in
`reference/licenses`; builds publish content-hashed copies through the existing
source-notice UI. The software's notices do not erase separate data licences.

EverlookDB exports were **not imported**: combined-export redistribution rights
remain unresolved. Questing.wiki is used only for previously verified exact links
and facts/attribution, not copied prose or artwork. No new speculative Questing
URLs were fabricated. EG observed co-completed quests are not treated as mandatory
prerequisites. Unlocalized EG trainer/window names are excluded from English names.

## Linked entities and reconciliation

The archive contains **2,524 native recipe/ability records**, **26,575 items**,
**15,862 NPCs**, **6,387 quests**, **10,791 objects**, 43 source instance definitions
(including raids), and **4,434 trainer relationships**. The union retains cached
native definitions missing from NorgannonDB. Only the application's 35 dungeon
identities are projected; gathering/passive definitions cannot invent routes.

**2,162/2,192 API recipes (98.63%)** have a distinct native-spell crosswalk.
154 new enchantment identities use bidirectionally unique profession, exact English
name, complete reagent IDs/quantities and non-item output type, corroborated against
the cached native table. They are labelled `derived_effect_exact`, never official
Blizzard mappings. **22 of 31** formerly unresolved guild-observed identities are
now mapped. Ownership still comes only from the actual Blizzard recipe ID.
Recipe IDs, native spell IDs, item IDs, NPC IDs and encounter IDs remain distinct.

112 of the new identities have conflicting skill thresholds between the pinned
sources. Their identities are retained but their routes are disabled. The other
42 increase planner eligibility from **1,476 to 1,518**. Uncertain learning ranks,
specializations and output quantities do not become zero, one or eligibility.
There remain 30 unresolved API identities, including nine observed by members:
56882,56881,4289,4293,4290,4297,4352,4399,7496. **4293 / 7428 remains unresolved**.
The 15 historical failed Blizzard acquisitions were not retried; this public raw
acquisition does not manufacture those missing responses or recipe ownership.

Examples covered by deterministic tests:

- API7999 -> spell14293 -> item11287 **Lesser Magic Wand**, quantity1 ->
  Simple Wood4470 x1 + Lesser Magic Essence10938 x1 -> trainer257020
  **Nasalanna Windsinger**, **Zephras Isle**, verified base fee **50 copper**.
  Her coordinates43.24,43.15 are now available from inherited area16593 data,
  labelled separately from verified name/teaching/fee facts. The archive preserves
  coordinate frame; no unknown coordinate becomes 0,0.
- API4301 -> spell7457 **Enchant Bracer - Minor Stamina** -> an enchantment
  effect, **not an item**. A known-recipe100-105 fixture calculates six casts,
  twelve Strange Dust10940, and no fabricated output quantity. Knowing spell7457
  does not grant API4301 ownership. Lack of auction prices leaves recipes,
  ingredients and learning details usable, with cost unknown.

469 native records have trainers, 1,895 have teaching items, 428 link through those
items to observed vendors, nine have teaching quests. 2,061 trainer edges have
Forever-observed fees, often standing-specific. Among API definitions, 457 have
trainer relationships and 383 have Forever-observed trainer evidence. Observed
standing6 prices do not overwrite base fees or imply that every player pays them.
New relationships appear in a local learning disclosure; legacy verified fee
arithmetic is preserved. Unknown fees are explicit and never silently added as zero.

Per-field evidence distinguishes observed Forever facts, inherited Classic facts,
conflicts and unknowns. Norgannon's mixed source envelope alone does not establish
Forever verification of every field. Its Alliance/Warrior base variants and the
other faction/class overrides are retained explicitly; the UI is not a full quest
availability simulator. Missing coordinates, class conditions and alternate
prerequisites remain inspectable facts, not invented linear requirements.

## Dungeon coverage

[All 35 before/after rows](reference-archive-coverage.md) and
[full machine-readable report](reference-archive-results.json) cover boss IDs,
quest IDs/chains, faction, prerequisite edges, pickup/turn-in NPCs, drops, exact
links and shared-wing scope. Counts include retained guide rows separately and
must not be summed as unique shared entities. Every dungeon remains partial.

The seven previously least-covered Forever records now have bosses/quest IDs:
Excavation Site3/18, City of Dalaran8/11, Drowned City6/19,
Krol'dok6/18, Alcaz5/1, Blackmaw8/5, Shaper's Terrace8/1.
Dire Maul, Scarlet Monastery and Blackrock Spire use explicit source wing keys;
Stratholme live/dead remains a shared unresolved scope. Smaller per-wing boss
counts replace the old duplicated whole-instance lists rather than deleting facts
from the shared archive. Unmapped object/item quest starters, missing exact wiki
links, unnamed records, unobserved fees and incomplete drops are not filled by guess.

Drowned City retains the verified outside-dungeon first step **The Second Rebellion**
(203), pickup **Sergeant Yohwa**, and the existing curated chain and turn-in facts.
The source's Captain Dreadrise260042 conflicts with curated270884; curated binding
is preserved and the conflict is retained, not resolved by matching names. Deathless
Marrow270885 and the existing quest-item drop remain intact. General loot links
are labelled as reported loot, not quest drops or complete/probabilistic loot tables.

One generated record feeds both Istanzie and Quando? preparation. The latter
retains Alliance/Both filtering; unknown faction is never silently Alliance.
Branches retain all/any requirements, related quests and the first actionable
step, without presenting arbitrary sorted IDs as a linear chain. Existing exact
links remain; missing links render ordinary readable text. No runtime source fetch.

## Build and update

Public acquisition, only on an approved bounded update (cached files are reused):

```powershell
python scripts/acquire_archive.py --cache artifacts/reference-archive --phase metadata
python scripts/acquire_archive.py --cache artifacts/reference-archive --phase norg
python scripts/acquire_archive.py --cache artifacts/reference-archive --phase eg
```

The pinned allowlist and build set are in the script. No credentials. Acquisition
fails on HTTP errors/budgets, does not retry, and keeps partial results. A changed
pin requires a separate cache/approved acquisition; no hourly collector work.

Offline regeneration from cached inputs:

```powershell
python scripts/build_reference_archive.py --raw artifacts/reference-archive --out reference/archive --project reference
python scripts/build.py
node backend/build.mjs
python scripts/validate_site.py
python scripts/report_reference_archive.py
```

The generator reloads the immutable73d177c base, so rerunning does not accumulate
records or progressively reinterpret its own output. SHA checks reject altered
raw files. Normalized archive entities and generated inputs are committed; the
original raw source files remain ignored and are never copied to dist.

Final measured uncompressed sizes: archive **30,596,082 bytes** (development only);
initial reference index **45,130 bytes**, previously44,222 (**+908 bytes**).
Application scripts add3,512 bytes; combined with the index delta, this is4,420 additional uncompressed startup bytes (no live timing claim).
All lazy feature partitions together6,342,704 bytes, previously2,182,239; these are
not downloaded on startup. Profession features3,010-951,338 bytes;
Enchanting391,840. Dungeon features4,982-179,398 bytes; Deadmines76,007,
Razorfen Kraul40,567, Drowned City32,262. Notices58,456 bytes. Content version
`b92a9bbd36c0`. HTTP/in-memory loaders and lazy artwork/fallback behavior are reused.
Native-only records are reference facts, not inferred craftable/ownership entries.

## Local verification and limitations

- 28 focused Python acquisition/import/archive/override tests: passed (the seven
  archive cases rerun after final data changes).
- 18 focused JavaScript planner/catalog/guide/loader/rendering tests: passed.
- Static build, standalone Worker build, public file/hash/subpath validation and
  repository JavaScript formatting: passed.
- Normal loaders and renderers tested with generated partitions for Deadmines,
  Razorfen Kraul and Drowned City in both entry points; no external static-data
  lookup. Known enchantment, wand trainer chain, missing fee, unknown quote,
  strict API ownership, cache corruption and acquisition ceilings covered.
- Checks are deterministic local component/loader tests, not authenticated browser
  or live-provider acceptance. No new browser harness or dependency was acquired.
  No deployment, merge or publication is part of this archive task.

Remaining evidence: 30 recipe identities; 112 conflicting threshold sets; current
Forever role/encounter proof for Captain Dreadrise; exact wing assignment for
Stratholme; complete drop/quest/object-starter coverage; verified exact links and
additional trainer/vendor coordinates, fees and conditions. Source restrictions
above remain. Integration/release needs a separate owner decision.
