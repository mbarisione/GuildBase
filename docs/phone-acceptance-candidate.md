# Phone acceptance follow-up to 972ff84

Test-only release; production requires owner approval of the tested commit. Catalog remains cacc439de2ce. No acquisition or changes to dungeon membership, fees, artwork or the frozen catalog. Included names remain complete; membership, 28 unassigned quests and Stratholme wing scope remain incomplete as documented in catalog-text-gate.md.

## Real observation and freshness
The old test app served an asset-bundled snapshot from 7 December 2026 09:06 Europe/Rome because ISOLATED_GAME_DATA=true forces the isolated asset source. Auction quotes use their separate live shared cache, explaining their independent updates.

Latest authorized real snapshot reused: https://mbarisione.github.io/GuildBase/data/site.json . generated_at and last_success_at: 2026-12-08T20:25:31Z (8 December, 21:25:31 Europe/Rome), status ok, 19 members. Collector schedule run: https://github.com/mbarisione/GuildBase/actions/runs/48153512218 , source 868b798b5bd3fc052a28b44278b66e48ee216759, completed successfully. No new collector or production publication was triggered.

Source snapshot SHA-256: 49371552a4eb06f893e4ab848ea91b65b9d03f3a9a611927c0e9ab15c2783e4d . Control: Wazza Gana (25149444), level 38, Tailoring 120/150, Enchanting 65/150, profession observation 2026-12-08T20:25:31Z. Partial-scan observation preservation remains in the unchanged collector.

The explicitly selected test configuration sets existing ROSTER_URL to the published site snapshot. Only dynamic site/dashboard/craftables reads use it when the test-only isolated flag is active; reference assets, players mapping and all account/booking/D1 bindings stay isolated. Public conditional validators are forwarded without cookies or authorization. Existing shared HTTP caching is reused. On a source failure, the bundled valid snapshot is available with its original timestamp; an open client refuses an older snapshot over newer data. Header refresh reads/revalidates existing data, never starts a Blizzard scan.

## Focused fixes
General player freshness appears only in the page header; missing data remains unknown, and event/auction source times remain meaningful. Craftable and growth rows have no item thumbnails. Shared popovers retain tap, outside dismissal and keyboard behavior. Growth learning source/location links stay in the route, with provenance in Progetto indipendente. Up to three unknown recipes render after ranking by estimated material cost per expected point; unknown cost stays unknown. Only selected route/alternative quote details are requested.

Background agenda rendering previously called renderProfessions -> renderGrowth and rebuilt an in-use form. The same account generation now retains the existing form; recalculation uses current observations and explicitly refreshed data updates the starting score without changing the chosen member, profession or target. Account-generation guards are preserved.

Dungeon Boss rows show names only; Quest rows retain linked/plain names and known pickup NPC/zone. Quest preparation retains chain details and the existing Alliance filter. Catalog/completion data unchanged.

Smazzi shares one compact results/favorites renderer, a line-chart icon beside price, and a right rail with star, refresh, then original Rome-local source time. Routine cadence/source copy is in Progetto indipendente. Decorative chart lines no longer intercept point taps. Action errors and unknown/empty states are retained.

## Verification
Focused tests: 16 passed. Built local disposable two-account fixture journey passed planner 19 crafts / 57 Heavy Stone, selection retention through agenda and header refresh, thumbnail removal, boss-only names, chart source-time stability, shared favorite cards, 320/390 light/dark overflow checks and no page errors. Fixture writes did not touch either deployed database.

Full JavaScript suite: 190 passed. Python application: 86 initially passed; two target-selection tests encountered duplicate module imports caused by the runner's injected PYTHONPATH. Correcting only the runner environment and rerunning the affected target-selection file passed all 11 tests. Reference Python: 36 passed. The separate remote-write utility test_isolated_cloud.py was deliberately excluded. Both application builds, public path validation, formatting and whitespace checks passed. Generated Worker results and published acceptance are recorded in the handoff.

Authenticated production-like read acceptance needs a real Battle.net login in the isolated verification window. No credentials or session tokens are logged or committed. No real test bookings, preference writes, favorites writes or Telegram messages are part of published acceptance. Telegram remains false/channel; no migration or reset.


## Owner layout correction
After the first authenticated acceptance, the owner requested matching 44px square rounded star/chart/refresh controls. The quote time is below the price and quantity in the body, while the right rail contains star and refresh only. This supersedes the earlier date-in-rail arrangement. No data, catalog or backend behavior changed in this correction.
