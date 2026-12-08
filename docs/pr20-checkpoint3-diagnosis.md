# PR #20 bounded checkpoint 3 diagnosis

Base: 8274c5905ab9553ac54c48639444431f137ab571. Frozen reference files and
acquisition are unchanged. The two application fixes below passed the authorized
local built-browser gate. Production and the published isolated app remain
unchanged; remaining catalog acceptance/performance follows this commit.
Original harness work was preserved in artifacts/checkpoint3-diagnosis/.

## Planner evidence

The normal built fixture selected Burro Loco (character 2), profession 164,
observed skill 114, target 120. The captured intermediate form states confirm each
selection. A second native hash-navigation event then invoked route() again; the
call trace shows renderGrowth() rebuilding the form and resetting it to personal
main Muriz Zone (character 1), Alchemy 171, skill 1, target 10. The actual rendered
known step was Elixir of Minor Defense, 1->10, 9 estimated crafts. Quotes were empty;
a controlled delayed 503 left static content available and showed the honest price
failure status. The failure was not caused by a competing Blacksmithing recipe.

Heavy Grinding Stone remains installed, eligible and correctly identified:
Blizzard recipe 1868, client spell 3337, output item 3486. The deterministic intended
membership is profession 164 / recipe 1868 / crafter 2. Passing that membership
through the actual knowledge function yields known recipe {id:1868}, skill 114,
cap 225. With no valid quotes it is the only known eligible candidate. The actual
planner returns one step, 114->120, 19 estimated crafts, 57 Heavy Stone (2838),
19 output items and an unknown material cost. Exact skill gains are not equated
with craft counts. All eligible known/unlearned candidates and materials are in
artifacts/checkpoint3-diagnosis/intended-planner.json.

A separate deterministic case supplies Bronze Shortsword as another known recipe
and complete fixture quotes: Bronze Shortsword legitimately wins with six crafts
and 66 copper. The planner is not changed to force Heavy Grinding Stone, and a
native spell ID used incorrectly as known-recipe ID still does not establish
ownership. The browser fixture now asserts member, profession, skill, cap, target,
known API recipe IDs and empty quote inputs before checking its expected recipe.
A real context or planner regression will therefore fail explicitly.

## Logout evidence

The existing selector #header-logout is correct. Clicking the account-label span
runs renderHeader(), which replaces the label node. During the same click's bubble
phase the target is detached: target.closest('.account-menu') becomes false even
though the original composed path still contains the account menu. The document's
outside-click handler immediately closes the dropdown. It remains hidden after
300 ms. This is a functional menu-access defect, not merely a timing assertion or
stale selector.

Logout itself worked through the normal account-page Esci button in the isolated
fixture. Before logout there was one favorite, one search result and one quote.
After logout: authenticated false, favorite IDs/results/quote memory all zero,
personal selection empty, search disabled, no favorite controls or open dialogs.
/account/session returned HTTP 200 / authenticated false, and reload stayed signed
out. No real account, production booking or published test data was changed.

## Minimal patch and checks

- web/app.js: ignore duplicate native hashchange events for the already rendered
  final URL. Explicit route() calls and navigation to a different hash still work.
- web/app.js: classify menu-origin clicks by their original composed path, so
  renderHeader replacing the label cannot turn an inside click into an outside one.
- tests/checkpoint3-state.test.cjs: four focused regressions exercise the frozen
  fixture and actual router in a VM, valid competing recipe selection, identity
  namespaces and detached-label event classification.
- tests/fixtures/reference-growth.json and the existing uncommitted browser journey:
  explicit deterministic knowledge/quote inputs and pre-calculation state assertions.

Eleven focused tests passed (four new regressions plus existing growth/reference
checks). JavaScript syntax, formatting and whitespace checks passed.

## Built-browser gate (8 December 2026)

The quantity/name assertion now inspects the actual reagent tile independently:
visible quantity `57`, accessible button name `Heavy Stone`. Keyboard activation
also reveals `Heavy Stone`. The frozen planner and rendered step agree on recipe
1868 / spell 3337 / output 3486, 19 estimated crafts, reagent 2838 x57. Duplicate
native hash navigation preserves Burro Loco. The header menu remains open when its
label is clicked; logout succeeds from that menu.

Immediately after logout and after reload, `/account/session` returns HTTP 200
with `authenticated: false`. On entry to Smazzi, the input and submit button are
disabled, the sign-in action is visible, and even DOM form submission sends no
auction request. Direct GET requests to `/auction/search?q=17056`,
`/auction/quotes?ids=17056`, `/auction/history/17056` and `/auction/favorites` each
return 401, no data, and no upstream calls. Favorites, results, quote memory, dialogs
and personal selection remain empty. `mainId` may be absent or null for an empty
selection, as documented by `readSelection()`; requiring an explicit null after
reload was a harness error. An enabled input observed inside the hidden Smazzi
view while the current route was Account did not establish guest search access.

These are local mocked OAuth/provider/D1 results, not published observations.
Full structured observations are saved in ignored
`artifacts/checkpoint3/browser-gate.json`, without credentials or truncation.

Reproduce after `python scripts/build.py` and `node backend/build.mjs` with the
existing Playwright dependency on NODE_PATH:

```powershell
$env:QA_REFERENCE_GATE = '1'
node tests/reference-browser.cjs
Remove-Item Env:QA_REFERENCE_GATE
node tests/reference-browser.cjs # Remaining built catalog acceptance/measurements
```

The runner serves dist through the real Worker with local in-memory D1 and mocked
external providers. It does not write remote records or send real Telegram messages.
Remaining catalog acceptance must pass on the resulting commit before deployment.
