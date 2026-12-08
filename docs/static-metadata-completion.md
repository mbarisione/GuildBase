# Static metadata completion after 4cf8eb6

This work remains on catalog/followup-enchanting-drowned-city. PR #20 stays at
9265a6c and neither deployment was changed. No collector, account, reservation,
Telegram configuration or runtime infrastructure was modified.

## Inventory and evidence

- [Before/after field table](static-metadata-fields.md).
- [Machine-readable coverage, per-field/per-dungeon comparison, acquisition and tests](static-metadata-coverage.json).
- [Rendered-record inventory](static-metadata-inventory.json).
- [Every remaining gap by typed ID and exact cause](static-metadata-gaps.json).

Scope: 1,518 eligible planner recipes; 410 recipes from the existing frozen guild
snapshot; 1,839 unique output/reagent item IDs; 319 Boss rows and 520 Quest
rows/chains across all 35 dungeons. The audit executes the actual client loader
and preparation filter. Quest rows may group multiple stable quest IDs; shared
wings repeat records. Trainer/learning NPC facts are measured per recipe, and
pickup/turn-in facts include the chain disclosure. This is not a count of all
raw archive entities. Existing item/recipe/reagent names were already complete;
missing names were chiefly 68 retained Boss rows whose NPC IDs were not joined.

Main changes:

- Shared item facts flow into profession partitions and the existing lazy
  craftable-definition payload. Item IDs, recipe IDs and native spell IDs remain
  distinct. Names are filled only when missing; observed combat metadata,
  membership and quantities are preserved. No new item metadata request on open.
- 1,318/1,839 displayed item IDs now have usable icon references, previously25.
  Six official Blizzard images are newly vendored. Source placeholder icons and
  conflicting same-ID/name matches are rejected. Existing observed Blizzard
  media takes precedence over inherited mappings; verified local art is reused.
- Learning methods now cover1,508/1,518 recipes, previously281. Trainer/vendor
  names cover869; 639 other recipes use item/quest/automatic learning and do not
  require a trainer. Locations cover859; required skill covers1,516, previously
  1,254. Newly inherited required ranks are labelled separately. The source
  contract explicitly defines automatic learning with profession/skill growth.
- Known trainers remain visible with unknown fees. Reputation-specific observed
  prices remain visible in the learning disclosure, but never become a verified
  base fee or silently zero. Six existing verified base fees are preserved.
- All319 Boss rows now have names. Typed IDs join retained guides to archive
  entities. Quest pickup/turn-in options and first actionable chain steps are
  carried through; a chain disclosure shows stage-specific NPC facts rather than
  inventing one final NPC. Both dungeon entry points use the same generated data.
- Verified exact links increase from90 to267 Boss rows and246 to474 Quest rows.
  The URL index proves a destination exists; it does not verify every page's
  game facts or grant rights to copy its prose. Faction filtering is unchanged.

## Sources, rights and bounded acquisition

Existing checksummed Blizzard/NorgannonDB/EG Link/LibProfessionDB inputs were
reused. Additional public acquisition used16 GETs,43,536,954 bytes,161.23 seconds;
15 successful files, no ZIPs and no individual metadata entity pages. Six reads
were artwork files. One404 for LICENSE was corrected to LICENSE.md using the
cached source tree. No repeated provider retries. Including the prior archive
run, acquisition totals92 GETs/156,911,882 bytes.

- wowsims/forever, commit f6df6fec62e4ef1bcf12b15e8b34be66c533814f:
  the MIT-declared generated Forever database and leftover database. Only stable
  item/NPC IDs, English names and icon identifiers were extracted; simulation
  statistics and inferred game rules were not imported.
- nexus-devs/wow-classic-items, commit8339771805564c6de7850ff9428be8e841f69622:
  the repository explicitly offers its JSON database for reuse under MIT.
  Only factual ID/name/icon fields were adapted. Records must match existing
  Forever IDs and names; no new expansion content was admitted. Classic-derived
  mappings retain their provenance. No Wowhead prose or tooltips were copied.
- One Questing.wiki Forever sitemap: exact typed URL index only. No individual
  page scraping or copied guides. SHA/URL records are retained.
- Artwork is Blizzard Entertainment's property, independently of metadata MIT
  licences. The six images came directly from its official render CDN; they are
  not represented as MIT artwork. Existing game-art attribution is preserved.

Napalmsteak's item-cache export was excluded because no redistribution licence
was established. No licence was inferred from public availability. Existing
Norgannon GPL/EG CC-BY notices remain and the two additional MIT notices are
published through the existing notice paths. Worker allowlists now include
these known notices and the six new static files; no deployment was performed.

## Reproduction

```powershell
python scripts/acquire_static_metadata.py --cache artifacts/static-completion
python scripts/complete_static_reference.py --cache artifacts/static-completion
python scripts/build.py
node backend/build.mjs
python scripts/validate_site.py
node scripts/audit_catalog_ui.cjs artifacts/static-completion/after.json
```

The tracked source plan pins hashes and URLs, with30 GET/100MB/80MB-per-file/
20-minute limits and one GET per second. Cached valid files make no new GET.
No automatic retry, credential loading, publishing or collector dispatch.
Source-version changes fail checksum validation and require explicit review.
Run the enrichment after the base archive importer when regenerating from raw
inputs. Public builds use the committed normalized data, not the raw downloads.
Raw datasets and original archives remain ignored development-time inputs.

## Actual built-browser verification

Catalog version74f80a2082ec. One isolated local journey with mocked OAuth,
in-memory booking data and unavailable-price fixtures passed without page
errors. Production accounts and bookings were not used.

- The Drowned City's five requested quests appeared in Istanzie and Quando?
  preparation; the verified quest203 chain entry and named pickup were retained.
  Blackfathom Deeps showed named bosses including Aku'mai.
- Lesser Magic Wand65-75:10 crafts; Nasalanna Windsinger, Zephras Isle,
 50 copper and verified training link. Its image and Simple Wood actually decoded
  at56x56 from local files, not fallback placeholders.
- Bronze Shortsword100-105:5 crafts; Therum Deepforge, Stormwind City,
 2 silver and verified training link. Its image and Bronze Bar actually decoded
  at56x56. Craftable tooltip displayed named reagents.
- Optional non-vendored CDN artwork was blocked in the fixture; facts, local
  sampled artwork and controls still worked. Image references are not a claim
  that every remote artwork file was fetched or decoded. There are no live
  third-party metadata lookups when cards open; optional art still uses static
  CDN URLs where no local file is vendored.

Screenshots/results are in ignored artifacts/catalog-visible-preview, including
wand-route-phone.png, bronze-route-phone.png, craftables-phone.png,
drowned-preparation-phone.png and blackfathom-phone.png.

Validation: full JavaScript suite180 passed; Python application88, reference28
and new acquisition1 passed. Both builds, public path/hash validation and
formatting passed. After the final chain-detail correction, the11 affected
catalog/rendering regressions passed again; the full suites were not repeated.

## Remaining limits

521 displayed item IDs lack a usable icon reference:498 lack supported metadata,
23 have conflicting identities/names. There are123 held icon conflicts across
the broader archive. These are not failed image requests. No guessed icon was
substituted. Only the sampled local artwork was browser-decoded in this run.

Ten planner recipes still have no supported learning method; two lack a usable
required skill. Missing base fees remain explicit (only six verified base fees),
even when an observed standing-specific price is known. Missing exact links and
locations remain indexed by ID in the gap report. Stratholme wing assignments,
30 unresolved API/native mappings and112 threshold disagreements are unchanged.
4293/7428 remains unresolved. No additional research or deployment was undertaken.
