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

Same isolated HTTPS Edge 390px setup and 1,200ms artificial market delay before/after. This raw-source harness excludes built-asset HTTP cache improvements. SQL counters count statements, not billable rows; body/transfer bytes are local browser observations. Times include browser automation overhead. Check-complete time is separate from first useful content. The harness field named fresh_ms measures request completion, not proof of a newer source observation. If a source fails or returns the same snapshot, no new fresh-price arrival is claimed.

| Path | Before useful/check-complete ms | After useful/check-complete ms | Before/after browser requests | Before/after body bytes | Before/after upstream requests |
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


Published acceptance at e9566cd: all three modeled-item images rendered with valid local mappings and no fallback, now using versioned asset URLs. All eight protected table fingerprints are checked around release; the live acceptance is read-only. Source-check outcomes and the final published timing table are recorded directly in PR #20, including the cold-opening regression rather than claiming universal speedup.


## Published before/after observations (same retained account/browser)

Before ec3ee31 versus first performance deployment e9566cd; cold means browser cache cleared, not reset D1/provider/edge state. Normal real source state varied. These are individual samples, not percentile guarantees. Internal fresh_ms means check completion: a failure or unchanged source snapshot is never claimed as a new price observation.

| Entry | Useful ms before/after | Check complete ms before/after | Requests before/after | API requests before/after | Transferred bytes before/after |
|---|---|---|---|---|---|
| app cold | 993/1981 | 1167/1996 | 40/32 | 2/2 | 277182/226942 |
| app warm | 1042/970 | 1058/1019 | 42/42 | 2/2 | 19228/9628 |
| character first | 115/107 | 117/110 | 1/1 | 0/0 | 300/300 |
| guild character first | 237/172 | 242/173 | 1/1 | 0/0 | 300/300 |
| the-deadmines first | 351/233 | 354/235 | 1/1 | 0/0 | 300/300 |
| the-deadmines preparation first | 11/5 | 13/7 | 0/0 | 0/0 | 0/0 |
| razorfen-kraul first | 274/257 | 276/258 | 0/0 | 0/0 | 0/0 |
| razorfen-kraul preparation first | 10/5 | 12/6 | 0/0 | 0/0 | 0/0 |
| character repeat | 235/203 | 238/206 | 2/2 | 0/0 | 600/600 |
| guild character repeat | 194/202 | 195/204 | 1/1 | 0/0 | 300/300 |
| the-deadmines repeat | 225/179 | 225/180 | 1/1 | 0/0 | 300/300 |
| the-deadmines preparation repeat | 10/6 | 10/8 | 0/0 | 0/0 | 0/0 |
| razorfen-kraul repeat | 220/191 | 222/194 | 0/0 | 0/0 | 0/0 |
| razorfen-kraul preparation repeat | 9/6 | 12/8 | 0/0 | 0/0 | 0/0 |
| character return | 241/198 | 243/200 | 2/2 | 0/0 | 600/600 |
| guild character return | 172/202 | 176/203 | 1/1 | 0/0 | 300/300 |
| the-deadmines return | 232/179 | 234/180 | 1/1 | 0/0 | 300/300 |
| the-deadmines preparation return | 10/6 | 12/8 | 0/0 | 0/0 | 0/0 |
| razorfen-kraul return | 209/188 | 212/190 | 0/0 | 0/0 | 0/0 |
| razorfen-kraul preparation return | 9/4 | 13/6 | 0/0 | 0/0 | 0/0 |
| Burro 114-120 cold | 78/68 | 21690/21970 | 4/6 | 1/2 | 7473/8417 |
| Burro 114-120 warm | 95/58 | 431/60 | 1/0 | 1/0 | 625/0 |
| Linen search cold | 24610/840 | 24613/1295 | 3/2 | 3/2 | 3849/1343 |
| Linen search warm | 38/34 | 433/462 | 1/1 | 1/1 | 640/670 |
| Linen history | 823/808 | 829/810 | 1/1 | 1/1 | 928/928 |
| existing favorite history | 36/25 | 38/28 | 0/0 | 0/0 | 0/0 |
| explicit price refresh | 56/55 | 890/860 | 2/2 | 2/2 | 1251/1316 |

The first cold app sample regressed (993 to 1,981ms), despite transfer falling from 277,182 to 226,942 bytes. This is retained evidence, not hidden. A diagnostic follow-up measured 1,171ms cold and 480ms warm. On that trace, script startup ended at 267/52ms, the dynamic dashboard at 356/87ms, and /account/session at 994/454ms; first useful personal content followed at 1,171/480ms. Authentication bootstrap/WAN remains the measured initial-load dependency; no authorization was bypassed to improve the number.

Planner price results contained valid listed quotes for all five ingredients, snapshot 2026-12-07T19:43:30.654Z; the API check completed at about 22 seconds with the plan usable throughout. Linen Cloth and Bolt of Linen Cloth refreshes failed in this sample: their usable original 2026-12-07T18:42:34.250Z observations remained visible with stale/failure flags. Thus 840ms is time to known content, not a successful fresh auction arrival. No fresh Linen snapshot was observed. This is a verified failure fallback, not fixture evidence or a claim that the provider became faster.

All three named icons had mappings, loaded actual local images in the deployed planner and displayed no fallback (versioned URLs ending ?v=5cacb9d32cc7). Fixture-only cases include forced indefinite waits, outage combinations, changed target/account and the two-version catalog correction. Published dungeon/preparation verification uses the shared renderer and actual static catalog; fixture calendar entry controls additionally cover the normal button journey. Both themes and 320/390/1440 layouts passed published regression checks.

The follow-up retains planner quote memory on the first Smazzi navigation in the same authenticated account; the account owner is set when accepting the session, while actual account changes still clear all private state. A focused browser regression confirms this cross-view reuse without a new quote API call.
