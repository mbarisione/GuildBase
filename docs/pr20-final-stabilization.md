# PR #20: final stabilization (7 December 2026)

Test only: https://guildbase-telegram-test.personal-migration.workers.dev/app/
Production and its delivery configuration remain untouched. PR stays draft.

## Accepted evidence

The owner reports repeated successful real two-account calendar editing tests,
and accepts the auction line chart/touch readout, tested Crescita flows and
Deadmines guide content. This is owner evidence, separate from automated fixture
acceptance. Auction-alert acceptance was deliberately declined because alerts
are retired, not because that test passed. Existing remote groups, cancellation,
reservations and accounts must be preserved.

## Changes

Only proposal creation and a real explicit participant withdrawal can create new
Telegram posts. Withdrawal first updates the original announcement, then posts a
short role/dungeon vacancy with its original stable booking link. Joins, edits,
reconfirmation and event cancellation only edit the original. No-op/replayed
withdrawals and cancellation seat cleanup never create a vacancy.

Additive migration 0009 stores vacancy jobs. Booking-domain triggers permanently
invalidate a vacancy after a seat refill, closure or cancellation. The existing
single delivery lease, execution-time fencing, bounded preparation/delivery
backoff, retry_after, permission checks, paid-broadcast prohibition and ambiguous
first-send policy serve both queues. A vacancy waits for the original to sync;
its claim atomically rechecks current revision, vacancy, expiry and openness.
Message uniqueness is enforced within and across both queues. Retention remains
30 days after departure via cascading proposal-instance deletion.

Ambiguous sends are deliberately not retried automatically. Vacancy diagnostics
are in telegram_vacancies; the existing proposal recovery tool addresses original
announcements only. An ambiguous vacancy requires operator review; leaving it
unsent is safe. Never use an unrelated message ID or reset it to pending blindly.
A booking can still change after the final SQL claim while Telegram is accepting
a request: there is no cross-provider transaction or message retraction guarantee.
No external queue or paid infrastructure was added.

Auction bells, threshold UI, evaluator and outbound sender are removed. Historical
watch/alert tables and migrations remain intact; authenticated legacy watch calls
return 410. The scheduler cannot send an old queued price alert. Favorites, market
selection, shared quotes, source timestamps, chart and history remain intact.

Character details now contain one Armory link, with no equipment lists, item
previews, renders or scoring. Only versioned release-verified mappings for the
exact ID/slug/region/ruleset may yield a direct link. No current direct profile or
search-prefill format has been verified, so real characters use the supplied
official Forever EU Armory search URL. Direct/mismatch cases use fixtures only.
Collector equipment observations remain unchanged.

## Verified link coverage

Deadmines entity associations were checked against
https://questing.wiki/wow-forever/dungeons/deadmines/ and its linked NPC records.
Rhahk'Zor (644), Sneed (643), Edwin VanCleef (639) have verified exact NPC pages.
Sneed's Shredder, Gilnid, Mr. Smite, Captain Greenskin and Cookie are verified
associations but their exact pages could not be verified in this pass: plain text.
The Defias Brotherhood is one chain row, linking the verified
https://questing.wiki/wow-forever/quests/series/65/ with verified first-quest 65 as
fallback. Other Deadmines quest series are not yet mapped; coverage is not complete.
Nine other dungeons reuse verified final-encounter names from dungeons.json as
plain text; no guessed wiki pages or unverified associations are linked.
All destinations are static, so detail opening never awaits a wiki or Armory API.

## Icons and performance

The current snapshot has no item_icons mappings for the four Crescita recipe
outputs (2850, 7071, 3486, 7958). Missing mappings immediately show the existing
fallback. Optional images keep that fallback until load, remove failures promptly,
and remember up to 128 failed URLs for 60 seconds to avoid repeated failure work.
No render-time metadata API was introduced. Optional recipe icons request eagerly only when their small card is created: combining hidden-until-load with lazy loading otherwise risks deferring the request indefinitely. Successful and failed image fixtures cover this.

Same isolated Edge mobile viewport (390 px), HTTP cache enabled, no request
interception: cold app 1091 ms/23 requests; reload 569 ms/23 requests, 20 HTTP 304.
Feature first/repeat/return usable timings (ms): character 186/186/186; dungeon
251/188/188; Crescita 10/8/8. Each feature phase had two local icon-192.png HTTP 304
requests, zero data/API requests and zero response body bytes. These are local
fixture measurements, not WAN/device guarantees; feature opens follow the same
app cold/reload setup. A direct character-detail open took 61 ms with no requests.

## Final acceptance

Checks: 85 Python tests, 137 JavaScript tests and 107 generated-Worker tests passed. Formatting, both builds, whitespace and public-path validation passed.

Automated fixtures cover creation/withdrawal/cancellation/refill/closure/expiry,
replays, lease loss/replacement, 429 and ambiguous acknowledgements, original and
vacancy binding conflicts, and a historical price alert remaining unsent. Isolated
OAuth/browser checks cover two-account calendar editing, Armory fallback,
keyboard access, compact wiki links, favorites/reload/account isolation, chart
and touch selection, themes and mobile/desktop. No real Telegram was used.

Owner checklist (changed behavior only):
- Check the single Armory link for yourself and a guildmate; personal choice stays unchanged.
- Open compact Boss/Quest links on phone; missing verified pages remain plain text.
- Confirm Smazzi has favorites/chart but no alert bell or threshold editor.
- Check Crescita fallback remains readable when an optional image fails.
- Vacancy posting has fixture acceptance only; real test delivery remains disabled.

Production rollout requires a separate owner decision and migration review.


## Focused Armory follow-up

Owner field evidence: Smazzi accepted; Deadmines boss links and The Defias
Brotherhood opened successfully on desktop and Questing.wiki is retained.
Mobile dungeon readability still awaits owner feedback. Those views are unchanged.

The owner verified these exact pages on a physical phone:
- https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory/character/muriz-zone
- https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory/guild/il-magazzino

This supersedes the earlier conservative mapping requirement: use the existing
collector roster slug at /armory/character/{encodeURIComponent(slug)}. The helper
only receives the viewed record, so a guildmate never inherits the personal main.
Missing/unusable slugs alone fall back to the official search. Unicode is retained
and encoded once; no runtime lookup or new Blizzard request is introduced.
A compact Gilda nell'Armory link is next to the I ragazzi heading.

Focused unit checks cover Muriz, a different character, Unicode encoding and
missing/invalid identifiers. The isolated authenticated browser journey selects
Muriz, opens Burro Loco from I ragazzi, checks both exact hrefs and confirms the
personal selection is unchanged. Builds, formatting and public paths are checked.
Real navigation observations are reported separately from this fixture acceptance.
Only the isolated Worker is deployed, with Telegram disabled; no migrations or
production writes are needed for this follow-up.
