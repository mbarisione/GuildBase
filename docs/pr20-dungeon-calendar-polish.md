# PR #20: header, dungeon and calendar review

Continues 13b5f10; preserves prior summary/header/footer, growth and Armory work.
No backend behavior, public access policy, migration, production or Telegram
configuration change. Smazzi remains for the owner's next walkthrough.

## Data trace and verified static coverage

Both Istanzie and Quando? preparation call questGuide with the same dungeon ID.
Previously MagazGuides.links held eight Deadmines names (only three exact linked
NPC pages) and one Defias chain. Razorfen had only its final encounter name and no
quests. The small lists were packaged data, not retrieval latency.

Development-only browser verification on 7 December 2026 followed the Forever
dungeon pages, their quest-planning pages, linked NPC/quest identities and series
pages. All included exact destinations returned the corresponding entity, and
association was checked against the dungeon record, not inferred from HTTP 200.
- https://questing.wiki/wow-forever/dungeons/deadmines/
- https://questing.wiki/wow-forever/dungeons/deadmines/quests/
- https://questing.wiki/wow-forever/dungeons/razorfen-kraul/
- https://questing.wiki/wow-forever/dungeons/razorfen-kraul/quests/

Deadmines now packages 12 documented encounters, including four optional/pre-run
rare encounters, and eight quest/chain rows. All formerly plain boss destinations
were verified. Added the three standalone errands, Shoni referral/assault chain,
Unsent Letter series, Paladin series, and two-stage Destruction in Deadmines
(first-quest fallback; no verified series destination). The existing complete
Defias series link remains. IDs and optional associations are in web/guides.js.

Razorfen now has eight documented encounters and five grouped quest/chain rows:
Alliance Journal/Crone/Mortality series, neutral tubers and escort, Horde
Fate/Guano series and Unholy Alliance series. Series contents, including branches,
were checked before grouping; faction labels prevent suggesting Horde errands as
Alliance-only work. Razorfen Spearhide appears in the source loot list but is not
verified as a boss, so was not added as one. Relevant source NPC pages are linked.

Coverage is explicitly partial, not presented as an exhaustive contemporary game
roster. Questing's Forever source credits include inherited Classic listings;
current in-game availability/unlock conditions still require field evidence.
The rest of the 35-dungeon catalog has eight other guide records containing only
verified final-encounter names and no quest lists. The remaining 25 have neither
a verified guide record nor final-encounter mapping. Exact dungeon-level wiki
pages are verified for these two only; unsupported More details actions are
omitted elsewhere. No live scraping occurs when opening either app view.

## Completion evidence findings

The existing public snapshot observed at 2026-12-07T08:06:22Z has:
- Muriz: Edwin statistic 63570 count 4; Charlga statistic 6139 count 1.
- Burro: Edwin count 1 and Charlga count 1.
- Moon: Charlga count 1, but no Deadmines statistic in the stored evidence.
Both dungeon final-boss mappings exist. Positive values support observed kills;
Moon's missing Deadmines value remains unknown and does not prove non-completion.
Other catalog entries without final-encounter mappings cannot be inferred merely
from missing character evidence. Missing mappings, missing statistics, zero counts,
positive kills, manual confirmations and manual exclusions retain their existing
separate semantics. Manual correction still wins until automatic mode is restored.
No new live Blizzard scan or production correction was performed for this review.

## UI and closing rules

One-line logo wordmark and balanced shared summaries retain accessible class
names, show class text on missing-icon failure, and preserve level/professions.
Compact Rome timestamps preserve full year/date/time in accessible labels/title
or disclosure; source observation fields and intervals are unchanged.
Boss/Quest columns stack on phones with individual touch rows. Missing/Completed
empty lists say Nessuno; eligibility/missing-statistic notes move into the footer.
Conferma manuale opens the existing native shared dialog. Closing discards drafts;
save uses the unchanged authorized/idempotent /completion command. Failures keep
the dialog/error/values; success refreshes the expanded card subject to filters.

Day-based groups close at the next Europe/Rome local midnight (including DST),
or earlier explicit enrollment closure/cancellation. The shortened calendar copy
matches that rule. Legacy departure/grace and booking semantics are untouched.
Proposal/own-seat editors remain independent in a consistent action group;
withdrawal/cancellation stay outside it. Day accordion state is preserved.

## Acceptance and release boundary

Isolated fixtures cover no-save cancel, failed save/retry, successful completion,
empty Missing, evidence popovers, static preparation parity, unchanged selection,
long names/Blacksmithing/missing-class-image at phone widths, and calendar editor
permissions/reconfirmation. Both themes and 320/390/1440 layouts are checked.
Screenshots of expanded Deadmines and a populated group use isolated fixture data.
No test announcement or production write is authorized. Deploy only the existing
isolated Worker with TELEGRAM_ENABLED=false; preserve bookings and confirmations.

Validation: 141 JavaScript tests and 85 Python tests passed; both builds, formatting, public paths and whitespace checks passed. Public layout/accepted craftable journeys pass at 320/390/1440 px; the separate two-account calendar editor/reconfirmation suite passes. Isolated before/after fingerprints include existing manual confirmations/corrections as well as bookings and account state.
