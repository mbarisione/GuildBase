# PR #20: final shared UI follow-up

Base: f1c0fe9e5e73939c8057cf657c2d2f70ea0f7257. Test-only candidate; no deployment
or production change in this pass. Frozen reference version a533f25db250 is unchanged.

## Logout acceptance completed

The prior focused built-browser gate verified the server session before optional
UI fields, immediately after header logout and after reload. `/account/session`
returned 200 / authenticated false. Empty selections allow an absent or null
`mainId`. Smazzi showed sign-in, disabled input/submit, and emitted no auction
request even on DOM form submission. Search, quotes, history and favorites direct
requests all returned 401, no private data and no provider calls. No additional
application authorization patch was needed. These are isolated mock-account/D1
results; they are not authenticated published observations.

## UI changes

- Shared summary identity is centered horizontally/vertically, name above icons.
  Guildmate details reuse the same compact summary without a recursive details
  action. Missing-profile explanations have unique IDs. Personal selection and
  the level/profession column are preserved.
- Observed progress retains actual event times, without an extra update line.
  Last-change headings now use `Ultima variazione: ...` with existing event time.
- Punteggi keeps names under static icons and scores, without name-popup controls.
  Unknown/stale status remains explicit.
- Boss and Quest use compact aligned rows. At the owner's explicit clarification,
  existing catalog `optional: true` entries get subdued `Raro` text (Deadmines 4,
  Razorfen Kraul 2). The asterisk/disclosure and visible quest faction badges are
  removed; catalog metadata, links and Alliance preparation filtering are intact.
- Search results and favorites share plain semantic source time, e.g.
  `8 dic, 03:42`, in Europe/Rome. The full instant stays in datetime/title/accessible
  text. Historical selection controls and chart code are unchanged; quote time
  always comes from the displayed item observation, including stale quotes.

## Verification and limits

- Both builds, formatting, public paths and whitespace checks passed.
- Complete JavaScript suite: 167 passed. Two additional deterministic DOM tests
  passed for source-time/DST behavior and optional-label/link/faction preservation.
  After removing an unintended edit in an unused legacy card branch during final
  diff review, all 15 affected checks passed; the static app was rebuilt.
- Built browser: 320/390/1440, light/dark, centered identities and no horizontal
  overflow; personal details and guildmate shared summary passed, selection
  unchanged. Static profession names passed at all three widths, no popup controls.
- The journey then timed out clicking the hidden `data-route=dungeons` link after
  viewport transitions. One targeted navigation-order correction and one rerun
  failed at the same link. Browser attempts stopped under the owner retry limit.
  Dungeon layout and Smazzi quote-time/history interaction are therefore NOT
  claimed browser-verified. Their rendering/data rules have deterministic coverage.
- Earlier frozen-catalog acceptance on f1c0fe9 passed Heavy Grinding Stone 114-120,
  19 crafts / 57 Heavy Stone, delayed/unavailable quotes, Alchemy, the explicit
  Enchanting 65-75 gap, Deadmines/Razorfen content and an uncovered dungeon.

Ignored evidence: artifacts/checkpoint3/browser-gate.json,
reference-browser-results.json, final-ui.json and final-guild-detail-phone.png.
The final browser result is intentionally failed, not hidden or relabelled passed.

## Handoff

No isolated deployment follows incomplete final UI browser acceptance. PR stays
in draft; existing remote test records, Telegram settings, production and catalog
acquisition remain untouched. Complete the documented remaining visual acceptance
under a separately agreed bounded run before deploying this UI commit.
