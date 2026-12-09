# Post-release refresh and dungeon patch ? test candidate

Production baseline: bee5b3136406db34ee5d55cee0e7ac631b89d432; active Worker
5e3f2faa-047d-4ac6-873c-1df7bc536d90. Production is unchanged by this patch.

## Refresh evidence and behavior

Read-only production inspection found runs 48193922944, 48188805490,
48177383129 and 48168747793 collected and published but failed their final
Worker acknowledgement with HTTP 401. For 48193922944 collection ran
00:13:06?00:13:58 UTC, publication succeeded, acknowledgement failed
00:14:05?00:14:15 UTC. The shared job remained running. The original client
also polled the latest singleton rather than the run it started/joined.
The exact OIDC rejection phase was not recorded by the old version; this
patch adds fixed, non-secret phase diagnostics and one bounded idempotent
finish retry. It does not weaken OIDC validation.

Terminal job receipts survive replacement by a new job in the existing
metadata store (30-day cleanup). Polling identifies its requested run.
A shared, at-most-once-per-30-second probe recognizes a completed workflow
whose acknowledgement was lost, reports a recoverable failure and leaves
snapshots intact. Calls and publication waits are bounded; after three
minutes the UI offers another explicit status/retry action rather than an
indefinite spinner. Another click joins an active run or starts a new one
if none is active. Success requires publication, not changed character
values. The header uses the fetched snapshot immediately; no reload is
required. Existing account-generation guards remain in place.

## UI and dungeon scope

Only the I ragazzi details summary uses smaller profession names.
Crescita no longer prints the coverage footer; calculation data is unchanged.
Optional bosses use collapsed Rari; required bosses remain visible.

scripts/project_dungeon_objectives.py projects existing cached Norgannon
objective targets, item drops and exploration locations onto existing
instance areas; explicit verified quest-drop/boss relationships also apply.
No downloads, new reference sources, descriptive text or artwork imports.
The generated partitions carry compact quest-ID lists, reusing existing
names, links and pickup facts. Shared-wing/unknown objectives are omitted
from details, with an explicit empty state. All prerequisite/preparation
records remain available to Quando?. Last in-dungeon objectives are chosen
per dependency branch, so an outside delivery cannot replace them.
Deadmines retains quest 166 as the Defias chain objective (not outside step
65); Razorfen Kraul includes standalone Willix the Importer 1144.

No migrations, production writes, Telegram announcements or booking edits.
Isolated delivery must remain disabled. Phone acceptance and real callback
results must be reported separately from deterministic regressions.

## Validation before isolated publication

Full source JavaScript: 210 passed. Python application: 88 passed.
Reference Python: 28 passed. Generated Worker: 125 passed.
Both builds, public paths, formatting and whitespace checks passed.
Built Edge checks observed summary sizing at 320/390 in light/dark (12.48px,
no page overflow), required/optional Deadmines grouping and final quest 166.
One fixture correction supplied missing character_ids. The journey then
stopped on an overstrong assertion expecting a Willix pickup zone; the
catalog supplies Willix's name, but zone/coordinates are unknown and omitted.
No further local browser reruns. The remaining live refresh and phone checks
are explicitly separate from these deterministic results.

## Owner acceptance and final typography corrections

The owner approved production release after the isolated authenticated run
48196200934 succeeded on 731bbea: 57.8 seconds, concurrent request joined,
header timestamp updated to 9/12 01:27 Europe/Rome without reload, selection
preserved. Deadmines and Razorfen Kraul published checks passed.
Two final CSS-only corrections: smaller single-line profession names in the
I ragazzi details summary (including the measured narrow-column allocation),
and Chain below the quest name in the pickup-reference secondary style.
Built Edge checks passed Blacksmithing/Leatherworking at 320/390 in both
 themes and confirmed Chain below its link. Catalog remains bf29b40e7ab0.
Prior full regression evidence is reused; affected UI checks/build passed.
Production rollout preserves true/channel; isolated Telegram stays false.
Rollback Worker: 5e3f2faa-047d-4ac6-873c-1df7bc536d90, source bee5b31.
No database migrations or resets are part of this patch.
