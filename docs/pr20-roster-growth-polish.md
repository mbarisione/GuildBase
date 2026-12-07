# PR #20: news, roster and growth presentation polish

Continues 84c6a89 on the same candidate branch. Previous home/personal/header/footer
work is retained. Production, Istanzie, Quando? and Smazzi behavior are unchanged.

News keeps its real event-derived latest timestamp, separate filters, observed
changes and date grouping. Rows omit repeated observation-interval sentences.
Profession overview uses the latest real profession-change event, or labels a
successful observation as an update when no change is known. Unknown is never zero.
Per-score freshness explanations and timestamps move into the existing footer.

Roster reuses personalSummary, including the same characterCard and styles,
English primary profession names/current scores, icons, class and level placement.
The grid only controls layout. Its external details action opens the viewed
character without changing personal selection. Armory gilda is a full-width primary
button after the introduction, using the accepted official guild URL.

Crescita uses an output element for the observed starting skill. No editable or
forged form value determines the start: calculation reads the selected member's
valid profession observation again. Missing/invalid observations disable the
button. Character/profession changes invalidate pending redraws and old results.

Planner math, route eligibility and quote fetching/cache are unchanged. Compact
steps display interval, icon/name and actual estimated count. Material tiles show
step totals and quantity-times-unit-price subtotals using the existing coin UI.
Names are accessible on touch, hover and keyboard; icon fallbacks retain names.
One route total preserves unavailable/partial prices and coverage gaps. Known
routes omit learning fees. Genuine routes already returned by the existing
alternative planner appear separately; unknown fees stay unknown, never zero.
No recipe destination is guessed. No alternative Questing.wiki recipe page has
been independently verified for this small catalog, so those names remain text.
Existing source links, quote timestamps, coverage and estimation caveats are in
the existing page-aware footer. No new disclosure system or runtime lookup.

Bronze Shortsword #2850: no mapping in the real public item_icons snapshot and no
verified named local asset. refresh_item_media currently queues equipped items,
not all craftables. Thus this instance is a missing mapping, not a bad URL or
loading regression. Optional load/error behavior remains covered by the preceding
release tests. A direct Questing item inspection was unavailable. No guessed icon
or collector expansion is introduced: keep the compact, named placeholder.

Verification uses isolated mocked Battle.net identities and prices. Muriz/Burro
fixtures cover read-only observed scores, clearing on switches, known/learnable
routes, priced subtotals and missing prices; keyboard/touch reagent names and
footer add no requests. Shared summaries are compared across all three views.
Screenshots of populated routes distinguish fixture prices from live quotes.
Real-roster browser checks are reported separately; no new real account login or
live price assertion is inferred from fixture acceptance.

Test-only deployment: guildbase-telegram-test; TELEGRAM_ENABLED=false/channel.
No migrations, real messages or production writes. Preserve existing records.

Checks: 139 JavaScript tests and 85 Python tests passed, with formatting, both builds, whitespace/public paths and public browser journeys at 320/390/1440 px. The isolated candidate journey covers phone/desktop and both themes; populated phone result screenshots use isolated fixture quotes.
