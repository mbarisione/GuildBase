# Catalog follow-up: Stage 2 isolated candidate

Based on fb6539d. Owner accepted the textual gate on 8 December 2026.

## Catalog scope
All 35 generated partitions validate. Included rows have complete boss and quest names; this does not establish complete dungeon membership. The 28 unassigned source quests and shared Stratholme wing assignments remain unresolved. No new acquisition, invented associations or URLs. Entries without verified links render as text.

Per-dungeon inventory and exact unresolved IDs are in [the accepted text audit](catalog-text-gate.md); the committed prior catalog-gap-followup reports retain source limitations. Artwork and fee acquisition are deferred.

## UI
Header refresh coalesces taps and retains valid observations on failure. Existing shared endpoints and cache rules remain authoritative. Open editors and planner inputs are preserved. Page-level source freshness replaces repeated overview stamps; detail source observations remain available.

Character progress reuses date disclosures; profession rankings expand inline. Crescita reuses craftable-style recipe details and keeps all eligible alternatives in a collapsed section. Recipe learning sources and unknown locations remain explicit; learning fees are omitted from rows and material totals exclude them. Dungeon Boss/Quest columns retain names, links, optional-boss Raro markers and Alliance-only preparation filtering. Source/coverage and estimation explanations are in Progetto indipendente.

Smazzi uses per-item shared-cache price checks and chart dialogs with a rounded copper Y-axis. Existing minimum-price payload has current.min_unit, quantity and ts; it does not supply two additional distinct unit-price tiers. No extra auctions endpoint is queried merely to fill them. Provider documentation: https://forever-ah.com/api/ . Attribution to Forever AH and Blizzard is preserved.

## Snapshot and safeguards
Deployment input was read with HTTP 200 from the existing isolated app through an ordinary browser: /app/data/site.json and /app/data/dashboard.json. Both generated_at and last_success_at: 2026-12-07T08:06:22Z, 18 members. Original timestamps retained. No credentials were persisted. Production bindings and data, PR #20, and test bookings are preserved. Test Telegram remains false/channel; no migration or reset.

## Browser limits
The reused local browser runner initially served its older preview directory. After correcting that path it confirmed the actual candidate script and collapsed alternatives, then stopped at an ambiguous summary selector (nested learning-source disclosure). Retry limits respected; remaining fixture browser checks are unverified, not reported as passes. Final checks: Python application 88/88; reference 36 passed (the separate remote test utility was discovered accidentally and requires an unavailable config; it was not run). JavaScript full run 186/187 with only the superseded fee-display assertion failing; updated assertion and all 7 affected-file tests passed. Generated Worker 114/114. Both builds, paths, format and whitespace passed. No repeated full suite. Published smoke results are recorded in the handoff.
