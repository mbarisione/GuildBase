# PR #20: Smazzi presentation and history selection

Baseline a39b9ba; existing candidate branch and draft PR head matched, worktree
clean before this pass. Production is excluded. No backend, schema, cache,
provider pacing, market or retired-alert implementation changes.

Search retains partial English names, exact IDs, Enter and the button. The label
is Nome dell’oggetto; caption and refresh copy follow the owner's text. The timer
already checks the active Smazzi view every 15 minutes; entry/search/manual checks
remain. This is a source freshness check, not a promise of a new snapshot.
Forever AH documents approximately hourly updates per house:
https://forever-ah.com/api/ . Market remains key 18 / house 110 EU PvP Alliance.

Results report the submitted query and capped displayed count (not an invented
total). An unavailable source is not reported as zero matches. Each list has its
own freshness summary: identical complete timestamps use Ultima rilevazione;
mixed/missing timestamps use Rilevazione più recente. Stale indicators remain
per item; a disclosure exposes the original semantic observation time. No visible
item IDs or per-card Fonti row. Provider/Blizzard credits, metric/gap explanation
and item-specific AHPrice links live in Progetto indipendente. Account expiry
closes and clears this disclosure too, preventing retained private item links.

Results and favorites use the same card/history path, existing stable IDs, stars
and account storage. History requests still share the existing in-memory promise
and server cache. Cached series remain visible while a request runs and after a
failure. Background-request acknowledgement is labelled Verifica richiesta, not
an indefinite claim that a refresh is running. No polling/retry framework added.

All genuine observations, real elapsed-time positions, gap breaks and 30-point
limit remain. Six-hour reference ticks are generated from UTC hours mapped to
Rome local 00/06/12/18, independent of scan times. Midnight labels use DD/MM;
collision reduction prioritizes date anchors without moving points/ticks. DST
transitions retain true elapsed spacing. A single off-tick observation does not
invent a reference tick. Latest valid priced observation is initially selected.
Tap/hover, roving keyboard focus/arrows/Home/End choose points; the bounded tooltip
shows DD/MM/YY · HH:mm. Price and accessible per-unit description update together.
Escape or the small dismiss control hides the tooltip; touch selection persists.
The tooltip cannot intercept plot touches. No dropdown, repeated chart heading,
observation counter or repeated provider labels.

Regression evidence includes Linen Cloth and favorites at 320/390/1440, both
themes, edge taps, keyboard/price agreement, no requests on selection/disclosure,
favorite reload, zero matches versus unavailable source, mixed timestamps,
single/empty/gapped histories, unchanged source snapshots after refresh and
failed refresh retention. Existing bounded timeout recovery runs in the current
candidate harness, as do the other UI review journeys. Unit checks cover Rome
midnight, both DST transitions, tick collisions and capped counts.

The legacy accounts-browser harness stops at its pre-existing textual navigation
symbol expectation (the current app uses SVG). Its auction input/time selectors
were updated, but unrelated legacy navigation/calendar rewrites are excluded;
the current candidate harness covers authenticated auction and expiry behavior.

Deploy only guildbase-telegram-test using its existing config, with Telegram false
and channel mode. No migration or remote fixture writes. Live verification is
read-only with the owner's Battle.net test session; favorite writes and pathological
histories remain isolated fixtures. Broader cache/catalog work remains separate.

Local validation: 148 JavaScript tests and 85 Python tests passed; the complete
candidate browser journey (including the existing timeout recovery), public
browser at three widths and focused calendar editor acceptance passed. Prettier,
both application builds, public-path validation and whitespace checks passed.
