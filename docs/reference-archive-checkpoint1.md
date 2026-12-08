# Reusable offline archive ? checkpoint 1

Starting application/data commit: `73d177c7fee822cda845ad460862344bd9edbf07`.
Branch: `catalog/followup-enchanting-drowned-city`.

**Source feasibility only.** No archive implementation, new data-table import,
build, deployment, collector run, credentials, database operation or PR20 update
has occurred. The owner is still testing `9265a6c` in the isolated app.
The previous mandatory execution rules require a checkpoint 1 stop and acquisition
approval before checkpoint 2. This document is the concrete acquisition proposal.

[Machine-readable assessment, source versions, hashes and 35-dungeon baseline](reference-archive-source-assessment.json).
Existing per-ID gap inventory remains [catalog-followup-current.json](catalog-followup-current.json).

## Findings and selected sources

| Source | Actual structured interface | Version / reuse | Proposed use |
| --- | --- | --- | --- |
| Cached Blizzard + three pinned archives | Existing2192 recipe responses, 2,517 native abilities, strict importers | Existing manifest hashes/notices unchanged | Reuse valid definitions, quantities and exact identity proofs; no broad Blizzard redispatch |
| [EG Link](https://github.com/JIVESCORP/eg-link-output-wowf) | Documented per-product/build JSON; `data/index.json`; `DATASETS.md` | Pin `2a8e1ca08a230b202298e07fc6be4247e8e27ec8`; CC BY4.0 explicitly covers compilation and contributed observations | Prefer actual Forever trainer services, required ranks, fees by standing, vendor costs, NPC positions, quest windows and observed prerequisites |
| [NorgannonDB](https://github.com/zmarotrix/NorgannonDB) | Linked data files, schema/provenance, maps and per-wing instances | Pin `d3d144a8b2d32ae7fb6a0390141f35b3aa55d216`; GPL-3.0 compilation plus source notices | Reusable baseline for all supported professions and all 35 dungeon identity cross-checks |
| [EverlookDB](https://everlookdb.com/data.html) | Free six-table JSON/CSV downloads; OpenAPI;100-ID batch reads; source-separated entity JSON | Schema build1.60.1.71309; upstream licences vary; no blanket export redistribution licence found | Schema/candidate cross-check only until the specific export reuse scope is established; do not launder restricted upstream data through an aggregator |
| [Questing.wiki](https://questing.wiki/terms/) | Robots200, advertised sitemap index200; llms.txt404; no documented public bulk/API grant located | Terms protect content; robots allow search/reference use and disallow training use | Preferred exact destinations; bounded link/sitemap verification, not wholesale page extraction or prose/art redistribution |
| [ForeverDB](https://foreverdb.net/developers) | Documented33-endpoint API | New API access paid from$5.99/month | Excluded under zero-cost constraint; no subscription, sign-in or key requested |

NorgannonDB's pinned `data/info.lua` reports a generated1.9 dataset dated
2026-11-22, interface16001, build1.60.1: **43 instances (including raids),2338
recipes,6163 quests,15830 NPCs and26575 items**. These are source metadata counts,
not imported counts or evidence that all 35 MAGAZ identities match. Its TOC still
advertises X-Schema1.1; the actual data header/contract must be validated rather
than trusting the stale TOC alone. QuestieDB source1.1.3 is pinned there to
8b8df2dc12a34e2eb82bc7105b40405dce1c01f7; pfQuest8.0.0 and DungeonJournal1.7.4
are named separately.

EG Link's schema covers trainer services keyed by spell ID, profession rank,
standing-dependent costs and observed locations, and explicitly states that no
account/character/machine identifiers are published. Its index/counts were not
acquired in this checkpoint, so no complete trainer coverage is claimed.

### Rights and excluded content

- EG Link licence text SHA-256:
  `5eebefd3682e32d661f307a28539b304e5e52fb1eb33ba214e61d7a57663e4f0`.
  Credit Efficient Games, link CC BY4.0 and identify modifications. The licence
  covers its own compilation/observations, not Blizzard ownership of game content.
- NorgannonDB licence text SHA-256:
  `3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986`.
  Preserve GPL-3.0 notice, source availability and source-specific attributions.
  Its notice says DungeonJournal by Exehn1.7.4 is included with permission dated
  2026-10-19 on condition of credit. The underlying permission text was not
  independently reviewed. A data block whose downstream reuse cannot be
  established must be excluded, rather than treating an owner's approval as a
  third-party licence grant.
- Keep Classic inherited facts usable, but label them; actual Forever observation
  wins when evidence conflicts. Do not equate Classic origin with a licence problem.
- Keep the former LibProfessionDB emulator-derived Sources/SourceNames and uncertain
  EverythingQuests inherited dump excluded. Explicitly licensed source-labelled
  alternatives can be assessed separately; no blanket exclusion of all GPL data.
- Do not redistribute artwork, guides, lore, addon libraries or source-site markup.
  Questing.wiki public access/robots permission is not a right to republish guides.
  No paid API or runtime third-party data dependency is proposed.

## Feasibility examples

### Recipe ? existing fully identified baseline

**Blizzard recipe7999 -> native spell14293 -> item11287 Lesser Magic Wand,
quantity1 -> reagents4470 Simple Wood x1 +10938 Lesser Magic Essence x1 ->
trainer257020 Nasalanna Windsinger -> Zephras Isle -> base fee50 copper.**
Rank10 and skill colours10/75/95/115 are already verified on the follow-up.
Exact coordinates remain unknown in that record; no0,0 pin is implied. This is a
single verified chain, not proof of trainer coverage across every profession.
The same relationship model will be applied to all eight supported crafting
professions, including learnable recipes absent from current guild knowledge.
Gathering/passive abilities stay in the archive but cannot create crafting routes.

### Enchantment ? one bounded source sample

`https://everlookdb.com/spell/7428.json` returned200, build1.60.1.71309.
The sample names Enchant Bracer - Minor Deflect, Enchanting, reagent10938 x1,
with creates0/yield0. Its effect description exactly matches cached Blizzard
recipe4293. This supports a **candidate** recipe4293 / spell7428 relationship;
it was not reconciled or imported at this checkpoint.

The archive needs `output.kind=enchantment`, distinct from an item output and
from an independently numbered enchant ID. It must not invent an item, produce
zero estimated casts, or default an unknown item quantity to1. The source also
returns six Classic trainer rows and no player-observed detail for that sample;
train_cost100 must therefore not be promoted to a verified Forever learning fee.

Start reconciliation with the31 observed unresolved recipe IDs. Require the exact
profession, full reagent IDs/quantities, supported effect identity/description,
build compatibility and bidirectional uniqueness. Store derived proofs separately
from explicit source links. Ambiguous cases remain unresolved. Never grant recipe
knowledge because a spell ID, name or product matches; character knowledge stays
an independent Blizzard recipe-ID observation.

## Shared archive and generation scope

Reuse existing Python importers, local raw-response cache, field provenance and
content-hashed profession/dungeon projection. No service, database, addon runtime
or new package is needed.

- Unique namespace-qualified recipe, spell, effect, item, NPC, area, UiMap and
  canonical dungeon entities. No assumed equality across ID namespaces.
- Recipe output is typed item/effect. Retain explicit quantities/ranges only;
  unknown and not-applicable are different. Skill colours and learning rank are
  separate facts, as are client-supported, obtainable and planner-eligible states.
- Learning relationships own NPC/recipe-item/quest references, required rank/level,
  standing, copper and non-copper costs, source/build and evidence quality.
  Unknown costs/coordinates are nullable, verified zero explicit. Do not replace
  a collection of NPC-specific prices with an unlabelled generic trainer fee.
- Deduplicated NPC/location entities retain area-vs-UiMap frame, faction and source
  provenance. A source's envelope name `game_client` is not proof every enclosed
  price came from the client. Prefer actual recorded trainer-window observations.
- Quest graphs preserve all/any requirements, optional breadcrumbs, offered-after
  observations and prerequisites as different relations. Preserve the verified
  first actionable step outside the dungeon. Do not linearize alternatives into
  mandatory prerequisites or infer a character's quest completion.
- Instance/wing records are explicit. Reconcile all 35 canonical MAGAZ IDs against
  source keys/area mappings, retain unresolved shared scope, and never fill a wing
  by a similar name alone. Record bosses, quests, chains, faction, requirements,
  pickup/turn-in, drops and exact-source-link completeness independently.
- Archive data is independent of guild recipe membership and auction quotes.
  Build per-profession/per-dungeon reachable projections plus shared hashed NPC
  data; use the existing lazy/in-memory/HTTP caches. Do not add the entire archive
  to the dashboard or perform per-card external requests.
- Use existing read-only details/disclosures for local recipe/NPC facts. Optional
  source links may navigate externally on activation; viewing local facts requires
  only generated MAGAZ assets. Preserve Blacklotunz's accepted craftable view.

### Bounded acquisition proposal (checkpoint 2)

**No new ZIP archives.** Fetch allowlisted raw files at the two pinned repository
commits and reuse the three cached ZIPs. First read their versioned file/build
indexes, then only relevant enUS data. Skip runtime code, translations not needed,
prose, art, flight/pet/telemetry tables and unrelated expansions.

Caps: **150 GETs, at most31 individual entity reads,1 request/second,20 minutes,
250MB total raw data,80MB per file**, with a lower provider limit taking precedence.
No automatic workflow redispatch. Stop on429/auth failure or sustained outage,
retain successful responses, and surface Retry-After. Persist endpoint, source
version, raw SHA-256, ETag/Last-Modified, status and size; conditional revalidation
for mutable exports, pinned immutable files reused unchanged. Reject oversized or
unknown-schema input before normalization. If the file index cannot fit this
budget, stop with actual sizes instead of silently expanding it.

No new Blizzard calls by default. If an official missing recipe definition is
needed, propose only that exact endpoint through the existing secure read-only
Actions mechanism, without the normal collector or publication. Never recover
credentials from other processes.

Checkpoint 1 used five conservative API/schema/example reads (schema and OpenAPI
were each read through both browsing and the structured HTTP parser; one7428
entity sample). Further probes stopped. Public licence/doc/robots metadata was
read separately, with bounded byte/time limits and no retries. No data-table or
new archive download occurred.

## All 35 dungeon baseline ? not new-source acceptance

The matrix below counts retained guides together with normalized imports.
Named rows, entity IDs and source links are different measures. Counts in a shared
instance scope repeat per wing; do not sum them as unique records. The full JSON
also records exact source-proof hashes and current shared scopes. The new pinned
source has not yet been downloaded/crossmatched, so additional coverage is
**unverified**, not promised complete.

| Dungeon | Bosses / named | Quest IDs / named rows | Chain groups | Faction rows | Prerequisite edges | Pickup refs | Turn-in refs | Drops | Exact links |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hall of Thanes | 5/5 | 5/0 | 0 | 5 | 1 | 4 | 0 | 0 | 9 |
| Ruins of Lordaeron | 8/8 | 15/0 | 0 | 15 | 5 | 10 | 0 | 0 | 22 |
| Excavation Site: Wetlands | 0/0 | 0/0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| City of Dalaran | 0/0 | 0/0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| The Drowned City | 2/2 | 10/10 | 1 | 10 | 6 | 6 | 6 | 1 | 12 |
| Krol'dok Stronghold | 0/0 | 0/0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Alcaz Prison | 0/0 | 0/0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Blackmaw Hold | 0/0 | 0/0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Shaper's Terrace | 0/0 | 0/0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Ragefire Chasm | 1/1 | 8/0 | 0 | 8 | 5 | 8 | 0 | 0 | 8 |
| Wailing Caverns | 9/9 | 10/0 | 0 | 10 | 6 | 10 | 0 | 0 | 18 |
| The Deadmines | 12/12 | 20/8 | 5 | 8 | 6 | 0 | 0 | 6 | 20 |
| Shadowfang Keep | 3/3 | 4/0 | 0 | 4 | 0 | 4 | 0 | 0 | 6 |
| Stormwind Stockade | 1/1 | 7/0 | 0 | 7 | 3 | 7 | 0 | 0 | 7 |
| Blackfathom Deeps | 1/1 | 14/0 | 0 | 14 | 6 | 12 | 0 | 0 | 14 |
| Gnomeregan | 6/6 | 29/0 | 0 | 29 | 16 | 17 | 0 | 0 | 34 |
| Scarlet Monastery: Graveyard | 0/0 | 3/0 | 0 | 3 | 2 | 3 | 0 | 0 | 3 |
| Scarlet Monastery: Library | 0/0 | 3/0 | 0 | 3 | 2 | 3 | 0 | 0 | 3 |
| Scarlet Monastery: Armory | 0/0 | 3/0 | 0 | 3 | 2 | 3 | 0 | 0 | 3 |
| Scarlet Monastery: Cathedral | 0/0 | 3/0 | 0 | 3 | 2 | 3 | 0 | 0 | 3 |
| Razorfen Kraul | 8/8 | 15/5 | 3 | 10 | 2 | 5 | 0 | 0 | 18 |
| Razorfen Downs | 1/1 | 8/0 | 0 | 8 | 1 | 6 | 0 | 0 | 9 |
| Uldaman | 7/7 | 32/0 | 0 | 32 | 27 | 24 | 0 | 0 | 39 |
| Zul'Farrak | 6/6 | 11/0 | 0 | 11 | 7 | 10 | 0 | 0 | 17 |
| Maraudon | 8/8 | 11/0 | 0 | 11 | 1 | 11 | 0 | 0 | 19 |
| The Temple of Atal'Hakkar | 1/1 | 20/0 | 0 | 20 | 18 | 19 | 0 | 0 | 21 |
| Blackrock Depths | 19/19 | 63/0 | 0 | 63 | 42 | 58 | 0 | 0 | 82 |
| Lower Blackrock Spire | 9/9 | 59/0 | 0 | 59 | 43 | 55 | 0 | 0 | 68 |
| Upper Blackrock Spire | 9/9 | 59/0 | 0 | 59 | 43 | 55 | 0 | 0 | 68 |
| Scholomance | 0/0 | 37/0 | 0 | 37 | 32 | 35 | 0 | 0 | 37 |
| Stratholme: Live | 11/11 | 22/0 | 0 | 22 | 18 | 21 | 0 | 0 | 33 |
| Stratholme: Dead | 11/11 | 22/0 | 0 | 22 | 18 | 21 | 0 | 0 | 33 |
| Dire Maul: East | 16/16 | 35/0 | 0 | 35 | 13 | 22 | 0 | 0 | 51 |
| Dire Maul: North | 16/16 | 35/0 | 0 | 35 | 13 | 22 | 0 | 0 | 51 |
| Dire Maul: West | 16/16 | 35/0 | 0 | 35 | 13 | 22 | 0 | 0 | 51 |

## Later verification and stop

Checkpoint 2 must report actual imported/reconciled counts and per-field source
coverage across all 35 identities, archive and per-feature sizes, and the exact
remaining evidence for every unresolved prioritized field. Check the linked
recipe example, a non-item enchantment and a quest chain with nullable facts.
Use deterministic tests for stale/raw version conflicts and missing fees/ranks,
quantities, locations and faction scope. Generated data must reproduce from pins.

Checkpoint 3 is local validation only for this task: builds, relevant suites and
one focused normal-entry browser acceptance, respecting the existing retry limits.
Verify both Istanzie and Alliance-only Quest da preparare with Deadmines, Razorfen
Kraul and The Drowned City; outside-dungeon preparation entry survives, no extra
external lookup. Measure transfer before/after, with no universal performance claim.
No test or production deployment is authorized by this archive task. Release
integration remains a separate owner decision.

**Stop at checkpoint 1:** approve the bounded acquisition strategy before importing
or implementing the archive. This is required by the owner's mandatory execution
instruction: ?At the end of checkpoint 1, STOP ? Do not proceed to checkpoint 2
until the owner approves the acquisition strategy.?
