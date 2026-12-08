# PR #20 reference catalog implementation (checkpoint 2)

## Reproduction

The sole development acquisition is dispatched through the existing manual probe
workflow with dataset `catalog-acquisition`; its dedicated reusable workflow is
`.github/workflows/acquire-reference.yml`. It does not collect characters, build,
publish, migrate, access accounts or change production. Limits: 3,500 new Game Data
GETs, at most two request starts/second, 35-minute script deadline inside a
40-minute job. No endpoint is requested twice in an execution. The five successful
diagnostic responses are seeded. Valid cached responses survive later explicitly
authorized runs. Three consecutive network/5xx failures, authentication failure or
HTTP 429 stop acquisition; no automatic redispatch or retry. Partial responses are
atomically saved every 25 requests and at exit, then uploaded and cached. The hourly
collector is unchanged.

Offline import (the three archives must already exist and match their pinned hashes):

```powershell
python scripts/import_reference.py --archives artifacts/reference-import --responses artifacts/reference-import/acquired-responses.json
node scripts/reference_catalog.cjs artifacts/reference-preview/data/catalog.json
```

The second command emits reference partitions only, not an application build.

## Data and mapping policy

Blizzard supplies API recipe IDs, English definitions, item IDs, actual quantities,
reagents and profession/tier membership. Native spell IDs stay separate. A match
requires exact profession, output ID, English name and complete reagent IDs/counts,
unique in both directions. These are `derived_exact`, not official Blizzard
crosswalks. The pre-existing Bronze Shortsword explicit reference is labelled
`explicit_reference`. Rejected/ambiguous evidence is retained separately.

Fixed output quantities must be positive exact integers (including API 2.0 -> 2).
Variable or unknown quantities are retained but are not planner eligible. No default
of one. Gathering/passive records, unsupported specializations, unsupported variant
categories and invalid/missing skill bands do not create routes. A known Forever
observation or captured native vendor can override the inherited MIT-curated
never-implemented flag; otherwise such recipes are excluded from planning.

The retained linear yellow-to-grey probability model remains an estimate, not an
official Blizzard chance. Unanchored orange=1 bands do not invent a guaranteed
interval: the usable model starts at yellow. Coverage and personal recipe/rank gaps
are explicit. Missing prices and fees remain unknown, distinct from zero.

## Provenance and rights

Use compatible Classic records as a baseline, overlay explicit Forever facts, retain
`forever_verified`, `classic_inherited`, `conflicting`, and `unknown` provenance.
Definition provenance does not assert every supplemental field is verified. Record
source versions and mapping method independently. Do not equate Classic origin with
a rights restriction.

AllTheThings MIT-curated factual instance, encounter, quest, prerequisite, faction,
NPC and coordinate records are imported from Camelot. Executable callbacks, lore,
descriptions, artwork, fonts and sounds are not imported. NPC containers without an
explicit encounter relationship are retained separately, not called bosses. Combined
instance wings retain a shared-scope notice, with no fabricated wing association.
Missing game names keep compact ID labels; no third-party page fetch occurs.

LibProfessionDB native Forever core and English names, its own captured vendor
sources/costs, and its MIT-attributed AllTheThings hidden IDs are used. Specific
emulator-derived Sources.lua/SourceNames.lua and borrowed emulator learning ranks
remain excluded where separate redistribution rights are unresolved; that exclusion
does not apply to all Classic facts. Trainer/fee unknowns stay explicit. Existing
verified Therum Deepforge/Bronze Shortsword learning data is preserved.

EverythingQuests' 28 IDs absent from its shipped Classic base are retained as an
unassigned Forever capture supplement, not invented dungeon associations. Its
inherited Classic quest/NPC/location tables are not imported because the upstream
dump's independent redistribution status remains unresolved. Root MIT software
licences are not presented as a guarantee of all underlying third-party rights.

Full attribution and MIT notices are included with the generated public partitions;
archive versions and SHA-256 hashes are in reference/manifest.json. Blizzard game
content remains credited to Blizzard Entertainment. No source ZIP or addon library
is bundled or required at runtime.

## Runtime scope

The initial dashboard contains no complete new catalog. Its existing reference
index contains only partition metadata. Each selected profession and opened dungeon
loads its compact content-hashed public file through the existing HTTP/in-memory
loader. Profession calculations use profession/skill-band indexes. The original
four recipes remain a compatibility fallback, not the primary catalog.

Existing ownership checks still use observed Blizzard recipe IDs. Preferences,
accounts, bookings, completion inference and retention are unchanged. Existing
shared quotes, account fences and stale-price timestamps are retained; expanded
material lists are split into the existing API's 20-item batches. There are no new
runtime Blizzard/third-party static-data requests. Existing verified artwork and
fallbacks are reused, with no new art downloads.

## Checkpoint boundary

Focused deterministic acquisition/import/planner/reference checks only. Full suites,
application builds, browser acceptance and the single isolated deployment belong to
checkpoint 3 and require owner approval. PR #20 remains draft; production and test
bookings/Telegram configuration are unchanged.

The implementation commit uses `[skip ci]` so the requested checkpoint boundary does
not launch the full regression/browser pipeline. Full CI is intentionally pending
checkpoint 3 authorization; focused checks are recorded in the results report.
