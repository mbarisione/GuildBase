# PR #20: five-day activity and Alliance quest preparation

Continues 9e55380 on candidate/day-groups-growth-history; worktree was clean.
Verified current draft PR head and the published roster before editing: one
Roster aggiornato il line, no roster-card timestamps. This already-completed
behavior is preserved, including missing-profile ? controls and personal-card
freshness. Crescita functional review, Smazzi, cache/preloading and explicit price
refresh are outside this pass.

Shared cards receive only a modest name/thumb size increase and a 3px lower icon
pair. Name margins/top placement and the right-hand level/profession column stay.

Home events show HH:mm. News selects today plus four prior Europe/Rome calendar
dates, not 120 elapsed hours. Selection compares Rome date keys, handling both DST
shifts and midnight. Stored events, collector retention and other views are
unchanged. Each matching day has one native details/summary with a full Italian
date; its events show time-only semantic time elements with original datetime
and full accessible date/year/time. Most recent matching day defaults open.
Expansion choices survive ordinary renders; filter changes reset to the newest
matching day. Filters run before grouping across the whole five-day window, so
collapsed older matches remain discoverable. Empty states remain explicit.

Istanzie retains both Boss and Quest and all links/records. Headings are stronger;
link typography is consistent, dividers become spacing. Existing optional flags
alone create inline asterisk buttons with accessible Boss opzionale labels and
keyboard/touch explanations. No new optional designation was inferred.

Quando? uses the same catalog through a preparation rendering option: quests
only, and only explicit verified Alliance/Both faction rows. Unresolved factions
are excluded, never assumed Alliance. Series destinations deduplicate chains.
An empty selection says Nessuna quest verificata per l'Alleanza.

Faction provenance comes from the already inspected exact Forever quest facts:
https://questing.wiki/wow-forever/quests/{id}/ (each record retains its source).
Deadmines: all eight packaged quest/chain rows are Alliance; includes the existing
verified series and Destruction in Deadmines first-quest fallback.
Razorfen: Crone/Mortality chain is Alliance; Blueleaf Tubers1221 and Willix1144
are Both factions. Fate/Guano and Unholy Alliance are verified Horde and remain
in Istanzie/catalog, excluded only from preparation. Result: 8 versus 3 preparation
rows. Boss records remain 12 versus 8 respectively in the underlying catalog.
Faction eligibility does not claim individual quest-log, unlock or class eligibility.

Tests cover five-day boundaries across Rome midnight and both DST shifts, filtered
older/collapsed days, expansion persistence, exact HH:mm/accessible full times,
verified/unknown/Horde faction filtering, chain deduplication and immutable source
records. Browser comparisons include Deadmines and Razorfen at both entry points,
optional marker keyboard/touch, no third-party scraping, card long names and both
themes. Existing calendar permissions/editors/reconfirmation and completion flows
are preserved. Screenshots distinguish fixture histories from published data.

Deploy only the existing isolated Worker, Telegram disabled/channel. No migrations,
messages or production writes. Preserve existing test records and keep PR draft.

Validation: 145 JavaScript tests, 85 Python tests, Prettier, both application
builds, public-path validation and whitespace checks passed. Candidate browser
acceptance passed (isolated fixtures, including two-account calendar/edit flows),
as did public navigation/recipe browser checks at 320/390/1440 and the focused
calendar editor browser. Shared-summary checks cover long names at 320/390 in
both themes. The published smoke check compares served source hashes and checks
both themes at those widths without remote account or booking writes.

Browser fixture histories establish the five-day/filter/refresh boundary cases;
they are not invented published observations. Published preparation screenshots
exercise the same deployed renderer with real static catalog data; fixture
acceptance additionally opens it through the normal calendar button. No new
real two-account authentication is claimed for this visual pass.
