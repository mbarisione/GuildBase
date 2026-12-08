# PR #20 follow-up ? 7 December 2026

**Calendar field-report follow-up:** [separate proposal/booking editors and reproduction](pr20-calendar-edit.md).

Candidate branch: `candidate/day-groups-growth-history`. Draft PR: https://github.com/mbarisione/GuildBase/pull/20 . Test app: https://guildbase-telegram-test.personal-migration.workers.dev/app/ . Production is unchanged; test Telegram stays disabled. This supersedes UI/coverage descriptions in next-candidate.md; its earlier measurements remain historical evidence.

## Integration and migration safety

Fetched main `868b798` and preserved PR #21's original watchlist commits, plus #22 `cbd03f7` and #23 `de3a276`, using merge commit `6078f55`. No cherry-pick or author replacement. Correct production service.json URL is retained; /app/service.json still explicitly selects the serving test Worker. Favorites, alert bell and Telegram alert routing remain integrated.

Both branches used 0007/0008 **prefixes**, but all four full filenames and target tables are distinct. All four migration files are byte-equivalent to their original Git contents after line-ending normalization; none was renumbered, overwritten or marked applied without execution. D1 records full filenames, not just the numeric prefix. No new bridge migration is needed.

Read-only actual inspection: test had 0001?0006, 0007_day_proposals.sql and 0008_auction_history.sql; tables day_proposals/history_points were present. Every incoming main table was absent, so creating the game-data and watch tables cannot replace an existing table. Production's recorded history still stopped at 0006 and the inspected incoming tables were absent. This is a future production rollout consideration; no production migration was authorized or attempted.

Disposable SQLite upgrades exercise both branches' recorded histories: preserve the recorded order, apply only missing full filenames, then verify original bookings, accounts, watch rows, quote observations and history rows unchanged, foreign keys valid, and new watch/history writes usable. No table deletion, rename, record transfer or production dump. Local adapter supports both sets. Test remote upgrade applies only `0007_game_data.sql` and `0008_auction_watches.sql`. Existing candidate files remain recorded.

Before remote changes: 4 groups, 2 reservations, 4 stable instances/outbox rows, 2 accounts/preferences, 90 history points. Original-row digests are retained only in ignored artifacts, including existing Telegram bindings without printing their destinations. The owner's two day proposals are for **7 December**, open and uncancelled, one with one reservation and one empty. That was the initial read-only state. Concurrent authenticated testing subsequently changed it as recorded below; the release does not reschedule, recreate or undo either group.

## Calendar

Native details/summary per date, localized short date and ?N gruppi su 3?. Empty groups count. Today opens initially; other empty dates occupy one collapsed row. Expansion persists on ordinary refreshes. Stable-ID links open the linked date and group after OAuth; phone direct links temporarily close a saved-open navigation overlay. No automatic reservation. Same-dungeon/day/time groups, three-group cap, enrollment closure, optional time and all existing booking rules remain unchanged.

## Smazzi, watch integration and measured waits

Responsive SVG line, one marker per distinct source timestamp, actual elapsed-time x positions and straight links between adjacent valid observations. Unknown/no-listing points use a non-price marker and break the line. Time labels use Europe/Rome HH:mm and show the date on day changes. Details always include the date and existing coin icons. Markers support keyboard focus, arrows, Enter/Space and touch; a native observation selector provides a larger phone control. One observation gives one marker. No invented hourly cadence or interpolation claim.

Favorites, AHPrice contextual Fonti link and watch bell remain. Dialog explains gte/lte direction and that notifications go to **all subscribers of the configured guild channel**, not a private message. Disabled watches no longer leave misleading watch-only cards. Watch-only cards preserve original quote timestamps, quantity and availability, including missing/empty distinctions. Numeric house cache keys are explicitly converted to text for a portable exact match. Watch writes remain server/account authorized and fenced against late session or refresh responses; ambiguous write UI asks the user to refresh before retrying.

Confirmed blocking paths in prior code: GET /auction/watches synchronously refreshed watched markets, and history awaited house/history requests before serving already stored points. GET watches is now read-only. Periodic watch checks share the quote cache, process a bounded rotating batch of 20, use a shared one-minute gate and write nothing when idle. Source timestamps, not reads, drive evaluation. Alert enqueue and observation advancement are transactional with reviewed watch-state predicates; stable watch/timestamp alert IDs make repeated/concurrent scans safe. A disabled/reconfigured watch cannot be advanced by a stale scan. No extra infrastructure or paid services.

Stored series return immediately, with a bounded background refresh via the Worker execution context when available. A shared per-item claim avoids duplicate refresh starts. An explicit refresh keeps the displayed series and quote while waiting. Frontend coalesces repeated history requests; ordinary rerenders do not download another chart. Existing upstream pacing, retry deadlines, 30/35-second budgets, original source times, 30 points and idle retention remain. The calendar delivery lease/hardening is unchanged.

Controlled authenticated fixture (400ms upstream delay): cold history about **402?403ms**, warm **1ms**, stale stored response **1ms**, response while scheduling background work **1?2ms**. Repeat reads create no observations or duplicate alert rows. Browser fixture covers save/reload/remove watch, independent second-account watches, favorite coexistence, chart interaction, expired-session cleanup and recovery. No real Telegram send.

Actual read-only public-provider timings (not authenticated Worker timings):

| Item | Request | First | Repeat |
|---|---|---|---|
| 2589 | search | 437 ms / HTTP 503 | 390 ms / HTTP 503 |
| 2589 | history | 7312 ms / HTTP 200 | 500 ms / HTTP 200 |
| 17056 | search | 4359 ms / HTTP 200 | 391 ms / HTTP 200 |
| 17056 | history | 10954 ms / HTTP 200 | 390 ms / HTTP 503 |
| 7067 | search | 375 ms / HTTP 503 | 391 ms / HTTP 503 |
| 7067 | history | 375 ms / HTTP 503 | 375 ms / HTTP 503 |

Successful history payloads confirmed house key 18 / Blizzard 110 and source snapshot `2026-12-07T13:42:21.583762Z` (14:42 Rome), 145 observations before retaining the last 30. Some requests returned 503; origin of those failures along the request path was not independently isolated. Neither an exact production incident cause nor real authenticated Worker latency is claimed. No user login was available. Required Forever AH / Blizzard attribution stays visible; optional reference links use Fonti disclosures.

The inherited main watch-alert Telegram sender remains separate from the hardened calendar outbox; this task preserves routing and does not claim that private-channel send/retry behavior has been accepted. In particular its inherited ambiguous-send retry behavior needs separate review before notification enablement. Test delivery stays false, so no alert or calendar announcement can be sent by this acceptance.

## Crescita: usable recipes and gaps

Static, attributable Forever data now covers four stable recipe IDs:

| Recipe | Model interval | Yellow / green / grey | Yield |
|---|---|---|---|
| Bronze Shortsword #1653 | 95?155 | 125 / 140 / 155 | 1 |
| Iron Buckle #4847 | 125?130 | 125 / 127 / 130 | 2 |
| Heavy Grinding Stone #1868 | 100?125 | 100 / 112 / 125 | 1 |
| Bronze Battle Axe #5341 (spell 9987) | 110?170 | 140 / 155 / 170 | 1 |

BBB is the functional/data reference for the first three. Bronze Battle Axe thresholds/materials are cross-checked against [Forever Guide](https://guide.wow4ever.se/en/items/7958), [client-difference record](https://bindonforever.com/spell/9987) and the actual guild recipe #5341/reagents. Learn-skill claims differ between some sources, so unknown fees remain unknown; no inherited Classic tariff is presented as verified Forever pricing. Trainer dataset retains stable NPC 5511, zone and provenance. No per-query third-party page fetch.

Planner separates guild known-recipe catalog, selected-character knowledge and verified skill-up data. It considers known and rank-usable alternatives **at each skill**, groups consecutive steps, and prefers actionable known routes. With complete comparable prices it compares expected material cost; with missing prices it cannot claim a cheapest route and prefers higher skill-up probability with a stable tie break. Learnable alternatives appear separately with trainer/zone, sourced prerequisite where known and unknown fees excluded from full totals. Steps show item icon/fallback, English name, interval, crafts, materials and price coverage. Consolidated shopping list and exact uncovered intervals remain explicit. No inventory inferred.

Actual public snapshot: Muriz Zone #1840385, Blacksmithing 130/225, knows all four modelled recipes. Burro Loco #2336439, 114/150, knows Heavy Grinding Stone and Bronze Battle Axe, not Bronze Shortsword/Iron Buckle. Hypothetical 120?140 is usable for both. With no complete comparable prices, Burro gets **20 known Bronze Battle Axe crafts**, 280 Bronze Bar, 40 Medium Leather, 20 Strong Flux. Muriz gets 6 Bronze Shortsword crafts for 120?126 and 14 Bronze Battle Axe crafts for 126?140: 226 Bronze Bar, 40 Medium Leather, 24 Weak Flux, 14 Strong Flux. Equal model probabilities use the stable recipe-ID tie break; this is not a cheapest-route claim without prices. Neither needs a new rank. With complete quotes the chosen intervals can change. No current live price total is invented. Orange gains are guaranteed per the adopted recipe model; yellow/green gains use an explicitly uncertain linear estimate.

Combined catalog coverage is 95?170, conditional on recipe knowledge/rank. For Burro it is 100?150 with his verified known recipes and observed rank; targets above 150 show a rank/data gap. Muriz's model covers 95?170. Existing default observed skill remains 130 for Muriz and 114 for Burro. Sources are static and linked; broader guild-known recipes without verified thresholds are not silently included.

## Equipment and quest capability limits

Same icon-based equipment grid serves Il mio piggì and I ragazzi. Every observed equipped item remains discoverable even without a level. Name, slot, known armor/stats/damage/effects, keyboard/touch tooltips and image fallback remain available without per-card API calls. Shared metadata only fills absent instance fields. Highest/lowest highlights exclude missing levels and cosmetic Shirt/Tabard, retain ties, show partial coverage, and never describe gameplay upgrades or fabricate an average. An exact verified aggregate would be preferable; none is verified here. No dead-end Armory control is rendered.

Current public observations: **Muriz has 16 equipped items, Burro 14, zero projected individual item levels**. Arygor is not in this snapshot. No explicitly sourced character aggregate, exact Armory destination or correct-character render is verified. Public projection absence does not prove that the upstream equipment/profile API omits a field. No local Blizzard client credentials or real authorized test session were available; no player credentials/token were requested or extracted.

| Capability | Candidate endpoint / authorization | Evidence in this run |
|---|---|---|
| Individual equipment levels | `/profile/wow/character/{slug}/equipment`, profile-forever-eu, en_US, app access token | Current collector projection contains items but no levels; fresh authorized payload unavailable |
| Explicit equipped/average aggregate | `/profile/wow/character/{slug}`, same public-profile context | Not present in published observations; meaning/availability unverified |
| Character render | supplied media link or `.../{slug}/character-media` | Correct-character render and freshness/payload not established with authorized access |
| Active quest log | candidate `.../{slug}/quests`, user token wow.profile and verified ownership | Forever support, exact route and complete-list semantics unverified; no authorized request made |
| Completed quests | candidate `.../{slug}/quests/completed`, user token wow.profile and verified ownership | Same; no positive evidence or completeness claim |

The quest paths above are investigation candidates, not an assertion that Retail routes work for Forever. A developer login is not ownership evidence for Burro or another guild member. No account-specific quest state is published. Only positive matching stable-ID evidence may support Nel diario/Completata; two complete negative lists would mean ?not currently in log, no completion recorded?, not ?never accepted? (abandonment remains possible). Since those lists are unavailable, the UI gives one concise section explanation and does not display invented personal states. Dungeon completion remains separate.

Deadmines remains seven short ordered touch-friendly disclosures with giver, zone, prerequisite and source. Lengthy coverage notes move into Fonti e copertura. No unsupported expansion of quest coverage.

## Acceptance, isolation and handoff

85 Python tests, 128 JavaScript tests and 99 generated-Worker tests passed, including both migration histories. Prettier, both builds, upload allowlist/public paths. Isolated HTTPS: two accounts, saved-open phone navigation/deep-link/OAuth restoration without joining, explicit seat booking, calendar expansion persistence, empty/occupied groups, watch/history save/reload/remove, account isolation, equipment with missing fields, mobile touch/desktop keyboard, both themes, session expiry and late response fencing. Legacy authenticated/calendar and public /GuildBase/ browser suites still pass. Real read-only source evidence is separated above from these fixtures.

No remote synthetic proposals, reservations, watches or alerts were created. Both disposable migration paths preserve their original records. Remote digest monitoring detected legitimate concurrent test commands rather than freezing or overwriting them; see the timeline below. Test TELEGRAM_ENABLED=false/channel is verified before writes and from deployed version metadata. Existing personal Free resources only; production stays unchanged. Test rollout and final source/version are in the PR handoff. No merge or real channel test is authorized here.

Shortest human check on TEST:

1. Accedete in due: aprite il link della proposta di oggi; un gruppo è ancora vuoto/attivo, l'altro è stato annullato durante il test autenticato. Per ripetere il confronto create esplicitamente un nuovo gruppo, senza ripristinare lo storico, e verificate l'indipendenza. Dopo mezzanotte serve una nuova proposta: le regole non sono state aggirate.
2. Smazzi: Linen Cloth, Light Feather e 7067; aprite storico, toccate/usate tastiera sui punti, salvate/rimuovete stella e campanella. Telegram resta spento.
3. Crescita: Muriz e Burro, 120?140; controllate ricette conosciute, materiali e prezzi mancanti. Aprite gli oggetti anche senza item level.
4. Quest: verificate la guida Deadmines; diario personale, aggregate/render/Armory e reali invii Telegram restano verifiche autorizzate separate, non risultati acquisiti.


### Concurrent owner acceptance during preparation

The initial remote fingerprints were taken at 14:20:47Z. While implementation was running, a third real test account was created at 14:35:34Z. The actual isolated audit records /reserve at 14:47:18Z, /change-dungeon at 14:48:41Z and 14:48:49Z, /reserve at 14:49:05Z and 14:49:30Z, and /cancel at **14:50:32Z** (15:50:32 Rome). The two additive main migrations were then applied at **14:50:54Z**. Thus those changes predate migration and were not caused by migration SQL. Deployment was paused on the digest mismatch, this timeline was checked read-only, and no booking/account/history repair was attempted. The day group formerly containing Tank is now cancelled (revision 2); the other is still active and empty. All 90 history points are unchanged.

This is evidence of real authenticated operations on the previous candidate; it is not a claim that two people accepted the newly deployed UI, a particular role, or a Telegram message. No agent-created remote booking, account or watch was introduced. The new current state is preserved through deployment, rather than restoring the original snapshot over the testers' work.
