# PR #20: roster timestamp and comparable growth routes

Continues 90c90d7 and preserves the separate dungeon/calendar review unchanged.
Roster freshness uses successful member freshness.roster observations only; never
page/build/profile time or the attempted scan time. There is one section timestamp.
Home/personal profile timestamps remain. Missing profiles get a keyboard/touch
question control that explains the distinct profile availability.

Both exact route headings share growthRouteView/materialTile/routeCost. Counts
always say creazioni stimate; the underlying skill-up model and material arithmetic
in web/growth.js are unchanged. Each unknown candidate has its actual available
interval, with partial coverage labelled. Totals deduplicate verified learning fees
by recipe ID. Verified zero, verified positive and unknown fees stay distinct;
unknown fees leave a useful materials total labelled Apprendimento escluso.

## Bronze Shortsword: separate facts

Verified 7 December 2026 using the exact Forever item, profession recipe, trainer
training list and NPC record:
- Crafted item 2850; Blizzard recipe ID 1653 retained; source spell 2742.
- Trainer method, Blacksmithing 95; thresholds 95/125/140/155 unchanged.
- Therum Deepforge, NPC 5511, Stormwind City.
- https://questing.wiki/wow-forever/npcs/5511/
- https://questing.wiki/wow-forever/npcs/5511/training/
- https://questing.wiki/wow-forever/professions/blacksmithing/#recipe-2742
- The recipe and trainer records both give a base training fee of 2 silver
  (200 integer copper). Individual reputation/other discounts are not verified.
The static learning record separates these facts from planner probability data.
A trainer stays visible even when a fee is unknown; only verified zero is Gratis
(Italian UI: Gratuito). Known-recipe routes never add learning costs.

## Exact icon trace

The existing snapshot contains no item_icons mappings for 3486, 2838 or 2850.
Therefore the previous renderer emitted no image URL and used placeholders; a
fallback test was not evidence of actual art. Exact Forever item pages identified
these Blizzard images, downloaded as small local JPEGs and integrity-pinned in
docs/game-assets.json. The existing Worker allows exactly these three new files,
not arbitrary image paths; the build allowlist validates their hashes.
- Heavy Grinding Stone 3486 -> assets/game/item-3486.jpg (1987 bytes).
- Heavy Stone 2838 -> assets/game/item-2838.jpg (2093 bytes).
- Bronze Shortsword 2850 -> assets/game/item-2850.jpg (1867 bytes).
Sources: https://questing.wiki/wow-forever/items/3486/,
https://questing.wiki/wow-forever/items/2838/,
https://questing.wiki/wow-forever/items/2850/.
All three are verified with successful browser image decoding, not placeholder
presence. Existing named fallbacks remain for genuinely missing art; other catalog
icons are not assumed complete. Assets retain Blizzard attribution and provenance.
No runtime scrape, new collector requests, or new external service is introduced.

## Burro 114 to 120

The current public snapshot has Burro Blacksmithing 114/150 and knows Heavy
Grinding Stone and Bronze Battle Axe, but not Bronze Shortsword. Without usable
quotes, the unchanged probability-first ordering picks 6 Battle Axe crafts.
The cheap-Heavy-Stone fixture selects 19 Grinding Stone crafts, requiring 57
Heavy Stone. This is ceil(sum(25/(125-s)) for s=114..119), not six crafts.
The unlearned Shortsword route takes 6 crafts: 30 Bronze Bar, 12 Medium Leather,
24 Weak Flux. Fixture prices 10/20/5 copper give 660 copper materials plus the
200-copper base fee once = 860 copper. The screenshot's fixture prices are not
live market assertions. Quote availability may legitimately select another path.

Checks cover both themes, phone/desktop layout, exact headings, arithmetic,
trainer destination, fee once/zero/unknown, roster-vs-profile freshness, actual
icon decoding and selector reset. Live authenticated quote selection is recorded
separately after test deployment. No preferences, bookings or confirmations are
written for acceptance. Keep PR draft; Telegram false/channel; production untouched.
