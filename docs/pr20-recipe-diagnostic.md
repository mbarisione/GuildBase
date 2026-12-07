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
