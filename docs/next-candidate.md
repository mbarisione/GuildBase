# Next candidate: isolated acceptance (5 December 2026)

**Current follow-up:** [7 December integration and acceptance](pr20-followup.md). The measurements below describe the earlier candidate.

Baseline main: `62b69aa1ffab908b00de21e29b0c6e8ffb55f5d2`. Preserves Blacklotunz/SabaNapo's integrated commits, including PR #19. Candidate branch: `candidate/day-groups-growth-history`. This is a draft for Matteo and Blacklotunz; **not a production release**.

Test app: https://guildbase-telegram-test.personal-migration.workers.dev/app/

## Calendar and compatibility

Seven Rome dates including today; three active groups per date, regardless of optional time, fullness or enrollment closure. Cancelling frees capacity. New group keys equal stable proposal UUIDs derived from account/request identity. All writes retain authenticated ownership, CSRF, command idempotency, transactional checks, seat uniqueness, reconfirmation and Telegram lease fencing. Time/enrollment edits keep the identity and update the same outbox record. Opening links is read-only.

`0007_day_proposals.sql` adds a side table, without changing old groups, reservations or proposal instances. Old timed keys, public/API aliases, 14-slot legacy response, message associations and original one-hour expiry remain supported. Legacy live groups count toward the cap. New clients use `days` and proposal IDs. Day groups expire at the following Rome midnight, not a suggested time. Retention uses the existing 30-day departure-based cleanup; for new day groups the stored departure is the selected local day start. No weekly limits return.

`0008_auction_history.sql` adds only bounded public market observations. Neither migration deletes or reassigns records. SQLite fixture migration verifies all old account/group/reservation/binding values and foreign keys unchanged. Test remote counts before: 2 accounts, 2 groups, 1 reservation, 2 instances, 1 binding.

Rollback must **not restore an old D1 dump**, which would erase newer bookings. Keep the compatible candidate backend/schema and correct or roll back the frontend feature on a forward-fix branch; old timed clients/API remain accepted. Do not deploy the pre-candidate Worker with day scheduling enabled: it does not understand day expiry or enrollment closure. Retain the previous test Worker version as evidence, not as a safe semantic downgrade once new groups exist. To abandon the trial, close new enrollment through the authenticated flow and review outstanding groups; never drop the side table or overwrite D1. A production rollout requires separate review and authorization.

## Character presentation and coverage

Casa stays compact. Il mio piggì and I ragazzi share summary/detail functions. Highest/lowest **observed equipped-instance** item levels retain ties; a lone known level appears once. Missing or required levels never become item levels. Existing tooltip behavior supports mouse, keyboard and touch dismissal. Instance stats override static cached definitions; available armor, damage and effects survive collector projection without additional API requests. Static item level never supplies a missing equipped-instance level. Profession rankings already had one global valid-observation timestamp and concise stale/unknown indicators; preserved.

Optional render/Armory links require explicit verification and Forever-only URLs; none are fabricated. Current public snapshot: 17 members, 671,965 bytes. Muriz Zone ID 1840385, level 34, Blacksmithing 130/225; Arygor was not present. No local Blizzard credentials were available. Unauthenticated media probes for muriz-zone and arygor, namespace profile-forever-eu, locale en_US, returned HTTP 404 with zero-byte bodies. These are **not authorized availability tests**. Correct-character media, payload size/freshness and exact official Forever Armory URL remain unverified; compact fallback is the released candidate behavior. No viewer, scraper or new render infrastructure.

## Crescita: exact data coverage

Only Blacksmithing 95 to 155: Bronze Shortsword and Iron Buckle (the latter 125 to 130). Original UI; difficulty/yield/material facts attributed to [BootyBayBroker Forever](https://bootybaybroker.com/forever/professions/leveling/blacksmithing). Never uses that site's US prices. Yellow/grey interpolation is an **explicit estimation assumption**, not a verified Blizzard probability; only orange skill gains are labelled guaranteed. Quantities round expected crafts upward, without promising success. Outside covered intervals there is no invented route. Alternatives are comparable at 125 to 129; no second verified route is claimed at 130 to 140.

Recipe knowledge comes from public recipe-ID/crafter mappings, not a nonexistent per-member recipe list. This is learned-recipe evidence, not the complete game catalog or player inventory. Trainer 5511 Therum Deepforge / Stormwind City has reusable provenance in guides.js. Its source marks teaching prices as inherited Classic; Forever acquisition skill/fees remain unknown and exclude unlearned recipes from full-cost rankings. A known recipe with observed sufficient maximum requires no new training for this interval. Item prices are shared authenticated batches; no recipe-by-recipe requests.

Real read-only acceptance: Muriz's observed 130 to 140, known Bronze Shortsword, max 225: **15 estimated crafts**, 75 Bronze Bar, 30 Medium Leather, 60 Weak Flux. Source snapshot `2026-12-05T10:19:51.359093Z`: 239, 130, 110 copper/unit respectively. Material sum = 17,925 + 3,900 + 6,600 = **28,425 copper (2g 84s 25c)**; training/acquisition fee zero for this known recipe. No vendor resale deductions or unverified vendor discounts. Isolated arithmetic independently sums 30/(155-skill) and verifies integer totals. This is an estimate, not guaranteed final spending.

## Smazzi history

[Forever AH documented API](https://forever-ah.com/api/): market 18, real EU PvP Alliance house 110; metric min_unit, integer copper/unit, resolution hour. Credit Forever AH and Blizzard remains visible. A new exact result automatically loads its history; multiple-result searches load only the opened item. No favorite/follow requirement. Quote stays visible while history loads or fails.

Authenticated and guild-gated history shares D1 data across accounts. Per-item timestamp PK deduplicates repeats, retains equal-price distinct observations, sorts out-of-order input and keeps the last 30. Null/gap and quantity zero remain distinct; no interpolated prices or fabricated observations. Compatible live payload is used on first lookup. Genuine cached current quotes can seed history during failure, never with request time. Shared provider pacing/retry deadlines remain unchanged; 30-second backend budget and 35-second client bound; successful history freshness 15 minutes, failure cooldown one minute plus any global Retry-After. Thirty-day idle cleanup, no polling of remembered items. Source timestamps never advance merely on reload.

Real read-only history: Light Feather 17056: 20,583 bytes in 1625 ms; Elemental Earth 7067: 21,112 bytes in 641 ms. Both supplied at least 30 distinct hourly points. Latest source timestamp `2026-12-05T10:19:51.359093Z`: 522 and 5,650 copper/unit. These are recorded observations, never hardcoded application prices. Backend cold/warm/outage behavior is fixture-tested; authenticated remote history still needs owner login.

Projection (not measured remote load): 100 recently queried items = at most 3,000 rows; 1,000 = 30,000, roughly 0.3/3 MB including estimated indexes. On-demand cold history uses one upstream request (plus shared house validation when stale), up to 30 inserted points, bounded trim/cache writes. Warm history uses no upstream and approximately two D1 reads plus existing authentication/ownership reads. Each actively revisited item can refresh at most once per 15-minute success interval; provider throttle and Retry-After can defer excess work. No distributed quotas, paid services or infrastructure added.

## Quest guide

Static preparation for The Deadmines: ordered IDs 65,132,135,141,142,155,166, Alliance/minimum level 14, stable NPC IDs/zones and per-record links to [Forever records](https://questing.wiki/wow-forever/quests/65/). Quest giver availability and Skyborne-specific restrictions need in-game confirmation. No other dungeon or Forever-exclusive quest coverage is claimed. Links open from dungeon details and a proposal without booking.

No authorized test Blizzard session or token is available to establish active/completed quest endpoint semantics, token scope/ownership or namespace support. Active/completed profile endpoints remain **untested with authorized access**; unauthenticated media errors do not establish quest support. Static guide explicitly says this. No addon API is treated as a web API, no completed-to-active inference, and no private quest state is put in public assets. Follow-up: with owner present, verify documented Forever character quests responses using the existing secure login; do not request credentials in chat.

## Checks and measurements

84 Python tests; 123 JavaScript tests; 94 generated-Worker tests. Prettier, both builds, upload allowlist and repository-subpath checks. New migration, cap/concurrency, close/reopen, midnight/DST, idempotency, equipment missing/ties, planner arithmetic/unknown costs, history dedup/cache/outage, quest stable-ID tests. Legacy timed-client HTTPS/browser fixture remains separate from candidate day-client acceptance. Existing session-expiry and ambiguous-mutation browser regressions pass.

Candidate isolated HTTPS fixture: two accounts, OAuth/session persistence, displayed character, proposal without a seat, stable link and explicit Healer booking, closure/reopening, time edits, growth default/learned recipe, quest chain, shared equipment tooltip/fallback, exact item histories, expired-session cleanup; 390/1440px both themes without overflow. Public browser acceptance at 320/390/1440px; cache acceptance with real browser HTTP cache and no interception. Fixtures never enter dist. No actual Telegram request or synthetic remote booking was used.

| Asset | Baseline bytes | Candidate bytes | gzip before / after |
|---|---:|---:|---:|
| `web/app.js` | 118,626 | 135,675 | 30,663 / 34,966 |
| `web/styles.css` | 36,888 | 37,681 | 8,297 / 8,487 |
| `web/index.html` | 13,386 | 13,848 | 3,878 / 3,969 |
| `web/growth.js` | 0 | 3,348 | 0 / 1,288 |
| `web/guides.js` | 0 | 2,402 | 0 / 619 |

Isolated cache fixture: cold 1047 ms / 354,606 response bytes; warm 658 ms / 16,270 bytes, 20 conditional 304s. Character detail opening: zero Worker/API requests. These are local fixture observations, not production latency. Snapshot unchanged; new features use small static catalogs, existing caches and on-demand history. Screenshots/private detailed measurements remain in ignored artifacts/candidate.

## Italian owner checklist after test deployment

- Accedi su **test**, verifica il tuo personaggio e riapri la stessa proposta dal link.
- Quando?: crea due gruppi uguali nello stesso giorno; il quarto attivo deve essere rifiutato. Orario facoltativo, chiudi/riapri e verifica i posti indipendenti.
- Con un secondo membro prenota Healer; dopo un cambio istanza riconferma. Non pubblicare nel canale: Telegram resta disabilitato.
- Il mio piggì / I ragazzi: controlla item level, tooltip e ritorno al tuo personaggio. Render e Armory possono mancare senza dati verificati.
- Professioni > Crescita: Muriz 130 a 140; verifica 15 creazioni stimate e materiali. Prezzi attuali possono differire dal record.
- Smazzi: 17056 e 7067, 30 osservazioni, tocca le colonne, ricarica. Il prezzo attuale resta visibile.
- Istanzie > The Deadmines > Quest da preparare: sette passaggi; nessuno stato personale dichiarato.

Migrations 0007 and 0008 have been applied only to the verified isolated test D1. Remote deployment status and draft PR are recorded in the handoff after verification. Production Worker/configuration, Pages workflow/schedule, credentials, accounts and Telegram are untouched.


### Published isolated verification

First candidate code deployment `6e52a09`: Worker version `77d806d8-460c-48d8-96ca-954752d0a0d0`. Exact JS/CSS/catalog bytes matched the isolated build. Live read-only browser checks passed at 390px and 1440px in both themes: seven dates, normal navigation, Muriz's real observed 130-to-140 recipe plan, no overflow or script/asset failures, signed-out gates, and OAuth redirect to the registered **test** callback with wow.profile. This verifies the redirect, not interactive Battle.net consent. Existing two accounts/two groups/one reservation/two instances/one message binding remain unchanged. Deployed flags independently read as test/channel/false. Production version remained `876b1505-bfb1-4d26-90ad-47878b7ae528`.

Draft PR: https://github.com/mbarisione/GuildBase/pull/20 . Initial independent JavaScript-quality run succeeded: https://github.com/mbarisione/GuildBase/actions/runs/47513384855 . Follow-up candidate source changes are checked on that PR; final source/version are in the release handoff.

Exact baseline browser-cache comparison (`62b69aa`, same 390px fixture): cold 1,124ms, 21 Worker requests, 330,013 body bytes; warm 660ms, 21 requests, 15,220 bytes and 18 conditional 304s. Candidate sample: cold 1,047ms, 23 requests, 354,606 bytes; warm 658ms, 23 requests, 16,270 bytes and 20 conditional 304s. Two new small static scripts explain the two additional requests. These single local samples are not a latency improvement claim. No new provider requests on initial app load or character-detail opening. History/planner requests occur only on demand; no collector API requests were added. Existing hourly collection/state retention is unchanged.

Remaining real checks require the owner's interactive test login: authenticated remote price/history, optional profile media and quest endpoint investigation. No credentials were requested while the owner was away. The exact next entry point is the test URL above; use Connettiti a Battle.net on that origin. Do not use the production app for this acceptance.
