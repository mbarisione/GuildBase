# PR #20: personal summary and shared-layout polish

Scope: Il Magazza (#home preserved), Il mio piggì, shared header/navigation
icons and the project-information footer. Accepted calendar, auction, dungeon,
Armory and Telegram behavior remains unchanged. Armory field acceptance is
owner evidence; mobile dungeon readability still awaits owner feedback.

One personalSummary component renders identical collapsed character cards in
both views, with page actions outside. Primary professions show English names
and current skill; unknown scores remain unknown and details keep current/max.
Freshness comes exclusively from freshness.profile, the selected character's
last successful profile observation. Invalid, missing or implausibly future
values use an honest unavailable label; a newer partial guild scan never replaces
that observation. Profile and profession timestamps remain separate in the
footer disclosure. Raw observations/retention are unchanged.

The logo and wordmark form one accessible #home link. Local inline outline SVGs
replace menu/theme glyphs. Theme preference, account dropdown/logout and the
sticky/collapsible menu are preserved. Long account labels truncate within the
centered button while the full name remains in its title.

The compact footer opens a native accessible dialog with close control, Escape
and focus return. It contains independent-project/Blizzard attribution, per-page
sources and concise observation/ownership notes. Forever AH's visible credit and
existing dungeon/growth source disclosures remain. Personal feed rows retain
observation dates and gains, with intervals explained once in the disclosure;
interval data remains intact. No new requests are needed to open details or it.

Verification: 138 JavaScript tests and 85 Python tests passed; formatting, both
builds, whitespace and public-path validation. Isolated mocked Battle.net browser
acceptance compares the same Muriz fixture at 320/390/1440 px in both themes:
identical summary DOM/dimensions, readable English professions, full-width actions,
logo-home navigation, account alignment, footer keyboard/touch/close/focus and
zero additional data/API requests. Partial-scan and missing-profile timestamps
are separately tested. Phone screenshots are isolated fixture evidence, not
physical-device or real-account acceptance.

Deploy only the existing guildbase-telegram-test Worker with Telegram disabled.
No database migrations, test messages or production changes are needed.
