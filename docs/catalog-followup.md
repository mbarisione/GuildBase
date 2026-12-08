# Catalog follow-up: bounded audit and factual fixes

Base: `9265a6c368f94846c7618132e5a2d62a11236032`.
Branch: `catalog/followup-enchanting-drowned-city`. PR #20, its branch and both
published environments are unchanged. No deployment, remote database operation,
Blizzard credential access or acquisition workflow was performed.

## Inventory first

[Baseline per-ID inventory](catalog-followup-baseline.json) and
[current inventory](catalog-followup-current.json) contain every rejected mapping,
every failed endpoint, all 35 dungeons including retained guide counts, the
recommended-recipe learning/art gaps and unknown-price deterministic member routes.
`visible_craftable` means listed in the cached public membership snapshot; actual
browser visibility additionally depends on the existing displayed-character rule.
Reference coverage never establishes a character's recipe ownership.

- 184 unresolved: **170 non-item enchantments** have no `crafted_item` in successful
  Blizzard responses, so the exact output-based crosswalk cannot match them;
  **5** have a conflicting native name/reagent signature; **9** have no native
  output candidate. **31** occur in observed guild recipe membership. None was
  silently mapped from a name, spell ID or output candidate.
- 15 requests returned transport status **0**, not a Blizzard HTTP response.
  Subtype was not captured; do not call them specifically timeouts or 404s.
  Two observed recipes are affected: **2387 Heavy Woolen Pants**, **4848 Linen Belt**.
  They cannot supply a generated route definition; other recipes maintain their
  profession-wide interval union. This does not guarantee a route for each member.
- The inventory records 36 pre-change and 36 post-change distinct recipes selected by
  the cached characters' next-ten-skill known-recipe plans with **unknown prices**.
  These are deterministic diagnostic recommendations, not live price winners or
  account preferences. The two priority leads are included even when not selected.
  Output and reagent mappings distinguish absent art, a rejected URL, a local
  asset file, and a permitted remote mapping whose HTTP/decode result is unverified.

### Failed acquisition requests

All paths below are `/data/wow/recipe/{id}`; evidence/timestamps and candidate
native thresholds (not mappings) are in the JSON inventory.

| Recipe ID | Name from cached tier | Observed guild knowledge |
| --- | --- | --- |
| 2387 | Heavy Woolen Pants | yes |
| 2388 | Phoenix Pants | no |
| 2393 | Enchanter's Cowl | no |
| 2400 | Star Belt | no |
| 4022 | Robes of Arcana | no |
| 4848 | Linen Belt | yes |
| 10424 | Felcloth Boots | no |
| 10425 | Runecloth Pants | no |
| 55541 | Earthenweave Vest | no |
| 55542 | Runecloth Cuffs | no |
| 58383 | Manaflare Mantle | no |
| 6878 | Mithril Gyro-Shot | no |
| 56789 | Gnomish Poultryizer | no |
| 58903 | SAF-T Ultra Precision Scope | no |
| 54412 | Orb of Souls | no |

### Seven originally absent Forever dungeon partitions

R/I = retained/imported. Zero known rows is missing coverage, not proof that the
dungeon has no quests or bosses. None had a retained guide; the archives contained
no matched instance scope. The 28 unassigned capture-only quests do not provide
sufficient faction/location/dungeon associations and were not guessed into them.

| Dungeon | Boss rows R/I before | Quest IDs R/I before | Follow-up |
| --- | ---: | ---: | --- |
| Excavation Site: Wetlands | 0/0 | 0/0 | Still absent: boss/quest identities, exact links, factions, pickup/turn-in locations and drops |
| City of Dalaran | 0/0 | 0/0 | Still absent: boss/quest identities, exact links, factions, pickup/turn-in locations and drops |
| The Drowned City | 0/0 | 0/0 | 2 boss NPCs, 5 dungeon quests + 5 prerequisites, 1 quest-item drop |
| Krol'dok Stronghold | 0/0 | 0/0 | Still absent: boss/quest identities, exact links, factions, pickup/turn-in locations and drops |
| Alcaz Prison | 0/0 | 0/0 | Still absent: boss/quest identities, exact links, factions, pickup/turn-in locations and drops |
| Blackmaw Hold | 0/0 | 0/0 | Still absent: boss/quest identities, exact links, factions, pickup/turn-in locations and drops |
| Shaper's Terrace | 0/0 | 0/0 | Still absent: boss/quest identities, exact links, factions, pickup/turn-in locations and drops |

### Shared wings still unresolved

These are shared instance facts, repeated per wing. Do not sum them as distinct
quest or boss counts. Wing assignment, many names/links, exact pickup/turn-in
locations and loot relationships remain incomplete; metadata is explicit.

| Shared scope | Imported boss rows per partition | Imported quest IDs per partition | Retained named boss rows per wing |
| --- | ---: | ---: | --- |
| scarlet-monastery-graveyard, scarlet-monastery-library, scarlet-monastery-armory, scarlet-monastery-cathedral | 0 | 3 | 0, 0, 0, 0 |
| lower-blackrock-spire, upper-blackrock-spire | 9 | 59 | 0, 0 |
| stratholme-live, stratholme-dead | 11 | 22 | 0, 0 |
| dire-maul-east, dire-maul-west, dire-maul-north | 16 | 35 | 0, 0, 0 |

## Exact fixes

### Enchanting

- API recipe **7999**, native spell **14293**, output **11287**, yield **1**, and
  reagents **4470 x1 / 10938 x1** already agree in the cached Blizzard definition
  and pinned Forever native data. The existing derived, bidirectionally unique
  mapping remains derived; it is not relabelled an official Blizzard mapping.
- Native orange=1 plus excluded borrowed learning rank forced `model_start=75`.
  The [Forever trainer table](https://questing.wiki/wow-forever/npcs/257020/training/)
  independently supports required rank **10**, thresholds **10/75/95/115**,
  **Nasalanna Windsinger #257020**, **Zephras Isle**, base fee **50 copper**.
  The override is identity/reagent/yield checked and fails on source drift.
- Deterministic known-recipe fixture 65->75: **10 crafts**, **10 Simple Wood**,
  **10 Lesser Magic Essence**, no gap. Below rank10 remains ineligible. Spell14293
  used as a recipe ID does not establish ownership. Unknown prices remain unknown.
  Known routes have no learning fee; unlearned routes use the verified base fee.
- **4293 Enchant Bracer - Minor Deflect** / candidate spell7428 is still excluded.
  Blizzard gives reagents and quantity but no crafted output identity. Its name
  does not justify relaxing the non-item crosswalk. No enchant output was invented.
- The trainer renderer previously ignored supplied trainer names unless present
  in the legacy global NPC list. It now uses the verified per-recipe trainer name.
  No exact Wand recipe page was verified; its name stays plain, trainer links are
  exact. No new Wand/reagent art was acquired; named fallbacks remain explicit.


### Additional cached Enchanting leads (not ownership mappings)

These native bands overlap the gap and have profession/name/reagent candidate
agreement with acquired definitions. An orange=1 sentinel or borrowed learning
rank does not verify availability at65. API and spell IDs remain separate. Only
Wand7999 received the independent rank/threshold verification in this pass.

| Native spell | Name | Candidate API recipe(s) | Cached native bands | Current blocker before fix |
| --- | --- | --- | --- | --- |
| 7418 | Enchant Bracer - Inferior Stamina | 4289 | 70/70/70/70 | no crafted output / strict crosswalk excludes effect |
| 7420 | Enchant Chest - Inferior Stamina | 4290 | 1/70/90/110 | no crafted output / strict crosswalk excludes effect |
| 7426 | Enchant Chest - Minor Absorption | 4292 | 1/90/110/130 | no crafted output / strict crosswalk excludes effect |
| 7428 | Enchant Bracer - Minor Deflect | 4293 | 1/80/100/120 | no crafted output / strict crosswalk excludes effect |
| 7443 | Enchant Chest - Minor Intellect | 4297 | 20/80/100/120 | no crafted output / strict crosswalk excludes effect |
| 7454 | Enchant Cloak - Minor Resistance | 4300 | 1/95/115/135 | no crafted output / strict crosswalk excludes effect |
| 7457 | Enchant Bracer - Minor Stamina | 4301 | 1/100/120/140 | no crafted output / strict crosswalk excludes effect |
| 7748 | Enchant Chest - Lesser Stamina | 4352 | 1/105/125/145 | no crafted output / strict crosswalk excludes effect |
| 7766 | Enchant Bracer - Minor Spirit | 4360 | 60/105/125/145 | no crafted output / strict crosswalk excludes effect |
| 7771 | Enchant Cloak - Minor Protection | 4362 | 90/110/130/150 | no crafted output / strict crosswalk excludes effect |
| 7776 | Enchant Chest - Lesser Intellect | 4363 | 80/115/135/155 | no crafted output / strict crosswalk excludes effect |
| 7779 | Enchant Bracer - Minor Agility | 4364 | 1/115/135/155 | no crafted output / strict crosswalk excludes effect |
| 7782 | Enchant Bracer - Minor Strength | 4365 | 80/115/135/155 | no crafted output / strict crosswalk excludes effect |
| 14293 | Lesser Magic Wand | 7999 | 1/75/95/115 | conservative model start; learning rank unverified |
| 14807 | Greater Magic Wand | 8000 | 1/110/130/150 | conservative model start; learning rank unverified |
| 1248458 | Enchant Bracer - Minor Intellect | 54401 | 70/110/130/150 | no crafted output / strict crosswalk excludes effect |

### The Drowned City

The factual supplement has **10 quest records**, comprising five dungeon quests
(**95787, 95788, 95789, 95791, 97130**) and five preparation prerequisites
(**203, 204, 207, 205, 95786**). The Southshore branch is one curated group with a
verified [The Second Rebellion entry](https://questing.wiki/wow-forever/quests/203/).
The other three rows remain separate, giving four useful preparation rows for
five Alliance/Both-faction dungeon quests. Bosses remain in Istanzie and outside
the quest-only Quando? dialog.

Pickups: Sergeant Yohwa733 (Rebel Camp), Loremaster Dibbs2277 (Southshore),
Krazek773 (Booty Bay) and Archmage Timear31439 (Alterac Mountains). Verified map
coordinates are retained for Krazek and Timear; conflicting Dibbs pins are not
silently chosen. Intermediate prerequisite pickup/turn-in details stay unknown
where not corroborated. Exact Questing.wiki destinations are used where available;
new quest pages and several NPC pages were unavailable, so verified Forever XP /
Icy Veins links are used instead of guessed wiki paths.

Boss NPCs **270884 Captain Dreadrise** and **270885 Deathless Marrow** are added,
without invented encounter IDs/order/completion rules. Drop relation:
Deathless Marrow -> item **276894 Ancient Gurubashi Idol**, quest **97130**.
Drop rate and quantity are unknown. Other bosses/loot, the three Horde dungeon
quests and the entrance pin remain incomplete. No profile-derived completions
or character quest ownership is inferred.

The lazy loader now honors curated chain membership and passes pickup/turn-in
facts and drop relationships into the existing renderer. No external fetch runs
on opening links, disclosures or static content. Actual entity navigation only
occurs when the member activates an external link. Coverage counts now include
both retained and imported records, with partial turn-in coverage explicit.

## Sources, provenance and rights limits

The frozen acquisition SHA-256 matches `docs/pr20-reference-results.json`.
All three original archive versions, SHA-256 hashes, notices and exclusions are
unchanged in `reference/manifest.json`. No archive, API response or hourly
collector work was added. Additional source checks were bounded to the two
prioritized entities; unavailable pages were not repeatedly retried.

- Blizzard cached recipe7999: build namespace **static-1.60.1_70399-forever-eu**.
- LibProfessionDB **1.10.1**, native build **1.60.1.70938**; original MIT notice.
- Questing.wiki Forever trainer/NPC/profession records: rank/threshold/fee check;
  exact NPC destinations. Publication date/build separate from native build.
- [Icy Veins dungeon guide](https://www.icy-veins.com/wow-forever/drowned-city-quests),
  Neryssa, dated **9 November 2026**, and exact NPC/item pages (database marks
  **1.60.1.70532**): independent quest, pickup, boss and drop corroboration.
- [Forever XP dungeon list](https://www.forever-xp.com/quests/zone/the-drowned-city/)
  and the opened quest pages: ID/name/faction/chain cross-check. Its Questie
  provenance is GPLv3; **no Questie database, site code, prose or artwork is imported**.
- Booty Bay Broker search produced other-edition/market pages; it was not used
  to establish Forever recipe identity or to change the auction provider.

`reference/verified-overrides.json` records the small manually verified entity
facts, checked date, field evidence and exact destinations. No blanket licence
for bulk redistribution of the sites or their underlying databases is asserted.
The original exclusions for emulator-derived LibProfessionDB sources and the
uncertain inherited EverythingQuests dump remain. Classic inherited data is
usable under the owner policy; uncertainty about rights is a separate issue.
Artwork redistribution is not inferred from source-code licences.

## Size and checks

Reference version: `7a0e2cf3c0bd`. Initial index **44,222 bytes** (+6,260 vs37,962 baseline); gzip estimate **7,180**. All feature partitions total **2,182,239 bytes**, gzip estimate **163,926**, loaded by feature rather than on dashboard entry. Enchanting partition **135,272**; Drowned City partition **9,641**. Artwork delta0. No full catalog in initial dashboard or collector.

- 17 focused JavaScript checks passed, including normal lazy-loader + dungeon and
  preparation rendering, exact route arithmetic/ownership, invalid drop references,
  faction selection, cache reuse, source time and asset allowlisting.
- 4 new Python overlay checks passed; 11 existing importer and 3 build-projection
  checks passed. Both builds, formatting, public paths and whitespace passed.
- Independent offline regeneration reproduced **50 files byte-for-byte**;
  all **41 referenced feature hashes** validated. No full suite/browser retries.
- No new live Blizzard fetch, physical-device test or new deployed acceptance is
  claimed. The owner continues testing9265a6c, unchanged.

## Remaining limits / handoff

The reference union now covers Enchanting1-300; actual known-recipe coverage,
profession ranks, prices and unavailable profiles remain character-specific.
All184 unresolved mappings and15 failed requests remain evidence-backed gaps.
Six newer dungeon partitions are still absent; Drowned City is partial, and11
wing routes share unresolved instance scopes. Unknown learning fees and icon
loads remain distinct from zero or successful art. The authoritative inventory
is the linked JSON, not an assertion of complete game coverage.

Reproduce using the existing cached inputs:

```powershell
python scripts/import_reference.py --archives artifacts/reference-import --responses artifacts/reference-import/acquired-responses.json --out reference
python scripts/audit_reference.py --acquired artifacts/reference-import/acquired-responses.json --snapshot dist/data/site.json --out docs/catalog-followup-current.json
python scripts/build.py
node backend/build.mjs
python scripts/validate_site.py
node --test tests/catalog-followup.test.cjs tests/reference-catalog.test.cjs tests/reference-growth.test.cjs tests/guides.test.cjs tests/reference-assets.test.mjs tests/final-ui.test.cjs
```

No release, merge, PR20 update, remote migration or Telegram operation belongs to
this follow-up. Integration/release requires its own owner decision.

Authored supplement hashing canonicalizes UTF-8/LF, with an LF/CRLF regression. Archive SHA-256 values remain hashes of their original bytes.
