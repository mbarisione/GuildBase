# PR #20 bounded Blizzard diagnostic

Owner policy: compatible Classic records are usable as a baseline, with Forever additions,
corrections and exclusions. Track forever_verified, classic_inherited, conflicting and
unknown independently of licensing. Classic inheritance is not a licensing restriction.
Stable identifiers, output quantities and planner thresholds must not be invented.

The manual `probe-dungeons.yml` workflow accepts `dataset=recipe-fields` on the candidate
branch. It reuses repository Blizzard secrets only in the runner, authenticates once, and
makes at most five static-forever-eu / en_US GETs: recipes 1653 and 4847, profession index,
profession 164, then a single unambiguous linked skill tier. An ambiguous/malformed tier
leaves request five unused. No retries; authentication/quota/source failures halt further
requests. Per-operation timeout is ten seconds. Static successful bodies and field shapes
are retained only in the existing one-day guildbase-dungeon-probe artifact. Credentials,
OAuth bodies, authorization headers and failed-response bodies are never logged or saved.

This mode does not run the collector, restore or mutate collection state, build, publish,
access accounts, change Cloudflare/D1 or enable Telegram. It does not import any reference
data. Prior checkpoint blocker notes describe earlier evidence; inheritance decisions are
superseded by the owner's Classic-baseline policy above.

Focused offline checks: `python -m unittest discover -s scripts -p test_recipe_probe.py -v`.
The diagnostic fixture is under scripts so this bounded probe does not trigger the
unrelated full JavaScript CI suite through its tests/** path filter.

The first live run 47913881496 made four successful GETs. It discovered tier 2938,
but initially skipped its canonical `static-1.60.1_70399-forever-eu` link. The validator
now accepts only the alias or a versioned Forever EU namespace. A narrowly fixed
`recipe-skill-tier-only` mode requests that discovered tier once (maximum one GET),
so completing this investigation does not repeat the four consumed requests.

## Live result, 7 December 2026

Exactly five static GETs completed with HTTP 200, no retries and no observed HTTP 429.
Discovery run: https://github.com/mbarisione/GuildBase/actions/runs/47913881496
Remaining-tier run: https://github.com/mbarisione/GuildBase/actions/runs/47914324318

The API canonical namespace was static-1.60.1_70399-forever-eu, while the acquired
LibProfessionDB native client records are stamped 1.60.1.70938. Preserve both source
versions; agreement and availability must not be assumed across these builds.

Recipe 1653 / item 2850 (Bronze Shortsword) reports crafted_quantity.value = 1.0.
Recipe 4847 / item 7071 (Iron Buckle) reports crafted_quantity.value = 2.0.
Reagent IDs and quantities are present. These quantity fields were omitted by the
existing extractor; they are not absent from Blizzard. No quantity range appeared in
these two samples; support for ranges elsewhere remains unverified. Neither sample
exposes a native spell ID, learning skill, trainer, fee or individual difficulty bands.
A recipe media ID is not a native spell ID.

The profession index returns 13 entries (12 normal professions and Test Profession
[DNT], ID 2933). Profession 164 identifies its sole skill tier 2938; the tier groups
recipe IDs by categories, proving a catalog traversal independent of guild knowledge.
Blacksmithing tier: 33 categories, 507 recipe rows, 507 distinct recipe IDs. Both sampled IDs are listed.
The tier reports minimum_skill_level 1 and maximum_skill_level 75. This is not
per-recipe progression evidence or proof that all listed recipes fit that range.
The SEASON OF DISCOVERY category contains 66 rows. Namespace inclusion alone is
not evidence that these are obtainable or compatible; keep variant-only/test and
non-crafting records out of planner eligibility unless supported by compatible data.

## Decision boundary

Quantities and catalog definitions can be obtained systematically via the verified
profession-index -> profession -> skill-tier -> recipe endpoints. This does not solve
the missing authoritative native-spell crosswalk. Prior 368 candidate matches remain
candidates, not ownership mappings. No additional queries were authorized or made.

Next step, if approved: bounded development-time catalog acquisition and extraction of
actual quantities, while leaving hourly collection unchanged. Apply the owner's
Classic baseline and Forever overlay to compatible, licensed records independently of
profession-specific blockers. Retain forever_verified/classic_inherited/conflicting/
unknown status, exclude unresolved-rights datasets specifically, and omit prose/art
without applicable permissions. Do not equate Classic provenance with a rights problem.

Detailed static evidence, response field lists, quantities, source versions, run links
and raw-artifact hashes are in pr20-recipe-diagnostic-results.json. The raw successful
static response artifact expires after one day; no credentials or OAuth responses were
persisted. Focused diagnostic fixtures: six passed after the concrete namespace fix.
No full suites, collector, builds, publication, imports, Cloudflare writes or booking
changes occurred. Stop after this report; PR #20 remains draft.
