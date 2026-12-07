# PR #20: data loading, reference catalog and operational cost

Baseline: ec3ee312a0126b5d76297d77273485679b6cd81e, clean candidate worktree and matching draft PR head. Preserve Smazzi, all prior UI passes and contributor authorship. Test-only deployment; no migrations or new infrastructure.

## Data map

| Dataset | Owner/source | Refresh trigger | Lifetime | Failure behavior |
|---|---|---|---|---|
| Character/profile/profession values and events | Existing collector, Blizzard en_US, original IDs | Existing hourly collector | Existing 30-day observation/retention policy | Valid values and per-dataset observation times retained by existing partial-scan logic; no new Blizzard call on character opening |
| Dashboard projection | Build from the same successful public snapshot | Existing publication/build; HTTP revalidation | Public no-cache/ETag, existing in-flight loader | Last published successful snapshot remains the source; collector state is not edited |
| Recipe membership and metadata timestamps | Snapshot's recipe IDs, profession IDs, crafters and observed/checked metadata fields | Snapshot publication | Dynamic dashboard, not immutable definitions | Unknown stays unknown; never infer verified character ownership from crafter names |
| Recipe definitions/items/reagents/statistics | Existing collector metadata cache, pre-collected snapshot | Build-time projection, content hash changes only with definitions | Public content-addressed asset, browser HTTP cache; lazy on craftables view | Legacy full snapshot fallback if a deployment races an old asset URL or the feature asset fails; merge preserves current membership/timestamps |
| Dungeon reference catalog | dungeons.json + existing guides.js + growth.js | Reviewed release/build | 12-character content version, public immutable cache; one resolved reference promise per page | All 35 identities indexed; unknown fields explicitly unverified; raw development retains legacy loader |
| Guides/chains/trainers/drops | Existing static records, Questing.wiki and original feature sources | Reviewed release | Versioned feature JS, reused in both dungeon entry points | No runtime wiki lookups; partial coverage notice remains; faction selection unchanged |
| Character/profession and modeled-item artwork | Existing vendored Blizzard icons, docs/game-assets.json provenance/SHA | Release asset correction | Versioned URLs, public immutable browser cache; images loaded only when used | Fixed dimensions and compact fallback; no image library prefetch |
| Auction quotes/search metadata | Forever AH, EU PvP Alliance key 18 / house 110 | Existing entry/search/15-minute/manual freshness checks | Existing shared D1 cache: successful checks 15 min, failure cooldown 60 sec plus Retry-After; unused cache 30 days | Authenticated cache-only first stage returns stored data without source work; normal second stage only if needed. No-listing/unknown/zero/failure remain distinct; original observation time unchanged |
| Quote refresh claims | Existing auction_cache table, no schema | Only expired per-item work | 35 seconds or token-fenced release | Atomic freshness recheck avoids duplicate work if another reader finishes between read/claim; crashed claim expires; existing 30-second source work budget/pacing remains |
| Browser quote memory | Current authenticated account only | Successful authorized cache/source reads | 15-min checked freshness; cleared on account switch/logout/expiry | Valid values retained on source failure; late account generation cannot repopulate them; no localStorage/private offline cache |
| Auction history | Existing D1 distinct source observations | History entry/explicit refresh and existing background mechanism | Existing 30-point limit, existing 30-day cache cleanup; browser reuse 60 sec | Cached genuine observations remain visible, same snapshot deduplicated; gaps remain gaps |
| Favorites | Existing account-owned D1 rows | Server-authorized star writes | Existing account/deletion policy | Owner derived from session; no public caching; ambiguous write recovery unchanged |
| Calendar/reservations/confirmation | Existing D1/server commands | Existing reads/poll/commands | Existing 30 days after departure | Server authority, revision conflicts, idempotency and Telegram bindings unchanged |

## Changes tied to measurements

The compact full snapshot was 465,584 bytes; its recipe records occupied 247,455 bytes, of which crafter membership alone used 50,914 bytes. This justified one lazy static recipe-definition asset, not another database. The legacy site.json remains complete for existing consumers and backend roster validation. The app uses a smaller dynamic dashboard; checked/observed metadata timestamps stay dynamic so check-only scans do not invalidate unchanged definitions. No whole-cache reset, new collector query, scheduled prefetch or per-user quota was added.

Crescita immediately renders the original skill model, quantities, trainer information and any known prices. Only eligible recipes for the selected profession/interval contribute ingredient IDs (114-120: five IDs; 95-99: three). Input changes remain available during source waits. Equivalent in-flight batches share a promise, final updates are fenced by target/character/account, unchanged costs patch only cost/fee nodes, and repeated valid calculations retain card/image nodes. A changed price-based route is replaced once at final results with a short explanation and preserved scroll position. Unknown price/fee arithmetic is unchanged.

## Controlled measurements

Same isolated HTTPS Edge 390px setup and 1,200ms artificial market delay before/after. This raw-source harness excludes built-asset HTTP cache improvements. SQL counters count statements, not billable rows; body/transfer bytes are local browser observations. Times include browser automation overhead. Fresh time is separate from first useful content.

| Path | Before useful/fresh ms | After useful/fresh ms | Before/after browser requests | Before/after body bytes | Before/after upstream requests |
|---|---|---|---|---|---|
| app cold | 85/103 | 80/95 | 20/20 | 406747/416483 | 0/0 |
| app warm | 85/104 | 78/94 | 20/20 | 406747/416483 | 0/0 |
| character first | 117/119 | 133/134 | 1/1 | 29579/29579 | 0/0 |
| the-deadmines first | 349/351 | 389/390 | 1/1 | 29579/29579 | 0/0 |
| razorfen-kraul first | 250/252 | 260/262 | 0/0 | 0/0 | 0/0 |
| Burro 114-120 cold | 73/1311 | 63/1301 | 4/5 | 7200/8429 | 5/5 |
| Burro 114-120 warm | 23/84 | 48/104 | 1/1 | 1247/1294 | 0/0 |
| Linen search cold | 1350/1355 | 1348/1353 | 3/4 | 28946/29206 | 4/4 |
| Linen search warm | 47/104 | 74/126 | 1/1 | 417/486 | 0/0 |
| Linen history #auction-results | 76/79 | 72/74 | 0/0 | 0/0 | 0/0 |
| Linen history #auction-favorites | 82/84 | 41/43 | 0/0 | 0/0 | 0/0 |
| explicit price refresh stale | 20/1262 | 80/1381 | 2/3 | 843/1406 | 1/1 |

Character and dungeon returns already required zero data/provider requests; they are preserved, not claimed as a new speedup. A genuinely unknown cold item still awaits source lookup. Cache-first checks may add a small API/D1 round trip when a refresh is needed; their purpose is immediate known content, not an invented improvement in provider response time. Published before/after WAN evidence is recorded on PR #20 separately after deployment. Baseline published waits included 21,690ms for fresh planner prices and 24,613ms for a first Linen lookup; usable planner content was already visible at 78ms, but calculation stayed disabled during that source wait.

## Coverage and provenance

The catalog is partial. 35/35 identities, 10 dungeon boss-reference groups, two detailed quest groups, one seven-step pickup chain, four modeled Blacksmithing recipes, one explicitly verified learning fee/trainer relationship. Existing official English names/IDs/ranges and faction rules remain. Six reported Edwin VanCleef item relationships are source-verified on [Questing.wiki](https://questing.wiki/wow-forever/npcs/639/), not verified drop rates or a complete loot table. No loot interface was added. Source notes retain original notices; icons remain credited to Blizzard. Unknown trainer relationships/fees and turn-in locations were not guessed.

| Dungeon identity | Range | Boss references | Quest groups | Pickup records | Turn-in locations | Reported drops |
| Hall of Thanes | verified | 1 | unverified | unverified | unverified | unverified |
| Ruins of Lordaeron | verified | 1 | unverified | unverified | unverified | unverified |
| Excavation Site: Wetlands | verified | unverified | unverified | unverified | unverified | unverified |
| City of Dalaran | verified | unverified | unverified | unverified | unverified | unverified |
| The Drowned City | verified | unverified | unverified | unverified | unverified | unverified |
| Krol'dok Stronghold | verified | unverified | unverified | unverified | unverified | unverified |
| Alcaz Prison | verified | unverified | unverified | unverified | unverified | unverified |
| Blackmaw Hold | verified | unverified | unverified | unverified | unverified | unverified |
| Shaper's Terrace | verified | unverified | unverified | unverified | unverified | unverified |
| Ragefire Chasm | verified | 1 | unverified | unverified | unverified | unverified |
| Wailing Caverns | verified | 1 | unverified | unverified | unverified | unverified |
| The Deadmines | verified | 12 | 8 | 7 | unverified | 6 |
| Shadowfang Keep | verified | 1 | unverified | unverified | unverified | unverified |
| Stormwind Stockade | verified | 1 | unverified | unverified | unverified | unverified |
| Blackfathom Deeps | verified | 1 | unverified | unverified | unverified | unverified |
| Gnomeregan | verified | 1 | unverified | unverified | unverified | unverified |
| Scarlet Monastery: Graveyard | verified | unverified | unverified | unverified | unverified | unverified |
| Scarlet Monastery: Library | verified | unverified | unverified | unverified | unverified | unverified |
| Scarlet Monastery: Armory | verified | unverified | unverified | unverified | unverified | unverified |
| Scarlet Monastery: Cathedral | verified | unverified | unverified | unverified | unverified | unverified |
| Razorfen Kraul | verified | 8 | 5 | unverified | unverified | unverified |
| Razorfen Downs | verified | unverified | unverified | unverified | unverified | unverified |
| Uldaman | verified | unverified | unverified | unverified | unverified | unverified |
| Zul'Farrak | verified | unverified | unverified | unverified | unverified | unverified |
| Maraudon | verified | unverified | unverified | unverified | unverified | unverified |
| The Temple of Atal'Hakkar | verified | unverified | unverified | unverified | unverified | unverified |
| Blackrock Depths | verified | unverified | unverified | unverified | unverified | unverified |
| Lower Blackrock Spire | verified | unverified | unverified | unverified | unverified | unverified |
| Upper Blackrock Spire | verified | unverified | unverified | unverified | unverified | unverified |
| Scholomance | verified | unverified | unverified | unverified | unverified | unverified |
| Stratholme: Live | verified | unverified | unverified | unverified | unverified | unverified |
| Stratholme: Dead | verified | unverified | unverified | unverified | unverified | unverified |
| Dire Maul: East | verified | unverified | unverified | unverified | unverified | unverified |
| Dire Maul: North | verified | unverified | unverified | unverified | unverified | unverified |
| Dire Maul: West | verified | unverified | unverified | unverified | unverified | unverified |

Heavy Grinding Stone 3486, Heavy Stone 2838 and Bronze Shortsword 2850 have exact item mappings to existing local JPGs, fixed dimensions, verified hashes and source links. All three rendered real images (not fallbacks) in the published baseline; post-deployment results are recorded separately. Other modeled output/reagent art without verified mappings keeps the fallback. No claimed complete artwork coverage. Profession/race/class artwork reuses the existing reviewed asset allowlist.

## Operational estimate / Free plan

No new Worker, D1, paid feature, queue, dependency or scheduler. No Telegram enablement, migration or production write. Shared source pacing and timeouts bound all requests; source failures do not create an automatic polling loop. A two-stage stale read costs one additional authorized API call; fresh stored reads and repeat in-memory plans avoid the source stage. Per expired item, claim/release adds at most two short cache rows operations (the existing primary-key index also contributes writes). Definitions/reference files use static storage only; quote claims expire at 35s and are released, with existing cleanup as a backstop.

Illustrative workload, not live metering: 12 members x 3 sessions/day x 5 auction/planner actions = 180 actions/day; at most 360 read/refresh API calls for those actions, plus the unchanged auth/calendar workload. With batches capped at the existing 20, a deliberately conservative 10,000-30,000 row writes/day for that auction workload remains below the 100,000 Free daily allowance; actual rows read/written must be checked in D1 Row Metrics (test counters are SQL statements, not billable rows). Ordinary warm usage is lower. The Free plan currently includes 5M rows read/day and 5GB total storage: [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/). Source credentials and billing configuration remain unchanged. No paid broadcasts.

## Verification and release boundary

Deterministic tests cover authorization on cache reads, concurrent per-item refreshes, the read-to-claim race, same snapshot timestamps, source failures, target/character/account fencing, retained DOM/images, duplicate calculation coalescing, lazy catalog fallback and release correction loading without clearing browser storage. Existing candidate journeys cover all prior UI, booking/reconfirmation and session expiry. Price/favorite writes use local fixtures only. The published test session is read-only. Protected remote test records are fingerprinted around deployment; ordinary price-cache/history observations may change. Production remains unchanged and Telegram remains disabled in the isolated Worker.

The legacy accounts-browser harness has the previously documented unrelated text/SVG navigation assertion; the current candidate harness is used for authenticated acceptance. Remaining unavoidable bottlenecks: brand-new source lookups, valid ownership revalidation when required for authorization, first uncached reference/image transfer, and WAN variability. Missing catalog coverage is listed explicitly above.

Final built payloads (uncompressed bytes): full compatible snapshot 465,584; first dashboard 312,019; deferred definitions 176,015. Definitions exclude source/check timestamps and crafters; those stay in the dashboard and are merged without advancing observations.

Validation: 156 JavaScript tests, 112 generated-Worker tests, 88 Python tests; complete candidate browser, version/correction/lazy-fallback browser, public 320/390/1440 browser, calendar editor browser, formatting, both builds, paths and whitespace checks. Published test-app measurements follow deployment on PR #20; fixture numbers are not presented as WAN speed guarantees.
