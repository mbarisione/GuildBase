# Combined MAGAZ integration release (review only)

## Sources and scope

Integration branch: `integration/magaz-recipes-calendar-telegram`.
Telegram source: draft PR #10 at `7e9a521`; recipe source: Blacklotunz's PR #9 original commit
`6c99f341d6b906d03e9b0c9654c80e2e348605c1`, preserved through a merge commit (no squash/re-authorship).
The daily calendar/grace policy is a separate commit. No production rollout is authorized by preparing this branch.

The window contains exactly 14 daily slots at 21:00/23:00 Europe/Rome. Expiry is departure plus one hour, exclusive;
the same local slot seven calendar days later enters then. Verbal consent is coordinated by guild members, and joins
remain explicit and capacity/ownership/revision checked. New proposals require future departure. There is no weekly per-account proposal cap in the booking/metadata draft; retention and historical audit remain unchanged.

## Isolated acceptance

Use only the existing `guildbase-telegram-test` Worker and D1 with the explicit ignored config
`backend/wrangler.telegram-test.json`. Its numeric database identity must differ from the trusted production reference.
The current target guard rejects unknown production identity before invoking remote Wrangler.

For recipe acceptance, the local test config selects `assets.directory=../dist` and
`ISOLATED_GAME_DATA=true`. This flag is honored only with `GUILDBASE_ENV=test`; the test Worker serves and validates
against its bundled real collector snapshot. Normal production still reads published Pages data. Build the site and copy
the separately captured real public snapshot to ignored `dist/data/site.json` before the test-only deployment. Neither
raw collector comparison state nor credentials are deployed. Do not copy fixture game data into that bundle.

The owner's fresh snapshot is `2026-12-02T19:42:46Z`: status ok, 17 members, 374 learned recipes, 247 with reagent data
and 230 with crafted-item data after the bounded optional-detail pass. Examples:

- Anti-Venom: Muriz Zone; 1 Small Venom Sac.
- Arclight Spanner: Giovi Deep and Kaotic Pinetree; 6 Copper Bar.
- Azure Silk Vest: Crazy Nysona; 5 Bolt of Silk Cloth and 4 Blue Dye.

Reagent availability here means source metadata, not possession in a player's bags or bank. Those inventories are not
collected. Missing detail remains unknown; subsequent bounded scans can fill the static cache. No crafted item or
reagent is invented from the recipe name.

Deterministic fixtures verify exact expiry, Wednesday proposals, capacity-limited grace joins, Telegram status/link
identity, seven-local-day replacement, 23:00 midnight rollover, both DST transitions, local midnight rollover, concurrent
bookings, OAuth destination restoration and the existing Telegram fencing/recovery suite. Real login, real Telegram
messages and clock-boundary observations must be reported separately; fixture clocks are never enabled in the remote
Worker. Never alter remote proposal departure times merely to manufacture a grace-hour acceptance result.

Test announcements start and finish disabled. Live messages, if separately authorized, must use the private test channel
and test proposals only. Disable/deploy in a finally/recovery step after the test, even if acceptance fails. Do not replay
the existing disabled outbox automatically. Old acceptance records remain at
[the test acceptance record](telegram-test-environment.md#live-acceptance-record).

## Evidence from this integration run

- Complete suites: 68 Python tests and 106 JavaScript tests; Worker/static builds, public-path validation and whitespace checks passed.
- Real Edge fixture acceptance: current navigation and recipe searches/crafters/reagents at 320/390/1440 px, both themes,
  reload/deep links; isolated HTTPS two-account OAuth/channel-link journey, authorization and shared calendar checks.
- Actual isolated Worker version: `69fb01b1-3e89-49f8-aa40-dd60f02838e8`, runtime source equivalent to `4df0ac1` after folding calendar tests into their dedicated commit.
  The selected remote D1 reports no pending migrations; no migration was applied by this integration run.
- Actual test Battle.net login restored the original linked cancelled proposal, with a clear cancelled status and no
  automatic booking. Reload preserved login. Real snapshot recipe searches for Arclight Spanner and Azure Silk Vest
  showed reagent metadata at phone/desktop widths. No JavaScript errors or production API requests were observed.
- The snapshot and recipe results above are real Blizzard observations. Capacity, exact expiry, next-slot replacement,
  DST, two-member booking updates and failure/recovery cases use isolated fixtures, not accelerated remote time.
- No new live Telegram announcement was sent in this run; test delivery remains false. A real newly available weekday
  proposal, a wall-clock grace join/expiry/replacement and same-post Telegram confirmation remain to be accepted on the
  remote test app. The earlier live Telegram acceptance remains valid evidence for its original scope only.
- Production configuration hash remained unchanged. No production deployment, migration, booking or collector-state
  write was performed. No test credential, private channel ID or database dump is tracked.

## Proposed production migration and rollout sequence (requires review/approval)

1. Review the integration diff and acceptance evidence. Verify personal Workers Free/D1 allowances and no paid Telegram
   broadcasts. Select the production Worker/D1 deliberately; do not copy any ignored test config, test credentials,
   sessions, snapshot, bookings or notification state into production. Set `TELEGRAM_ENABLED=false` and
   `TELEGRAM_CHAT_TYPE=channel` in the local production config; keep delivery disabled throughout migration and smoke tests.
2. Inventory applied production migrations without applying anything. Take an access-restricted backup into ignored
   local storage using the existing D1 export procedure. Check bindings before additive migration 0006:

   ```powershell
   python scripts/telegram_admin.py --config backend/wrangler.toml check-bindings
   ```

   Conflicting bot/chat/message tuples abort the index migration. Stop and review; never delete/reassign bindings to
   make it pass. Migration 0005 remains unchanged. Apply only pending repository migrations after approval:

   ```powershell
   python scripts/wrangler_target.py --config backend/wrangler.toml migrate --remote
   ```

   Recipes/calendar require no additional schema. No participant/reservation migration or data reset is required.
3. After approved integration/merge, build and deploy the reviewed production Worker with Telegram still false:

   ```powershell
   npm run build
   python scripts/wrangler_target.py --config backend/wrangler.toml deploy
   ```

   Use the existing main-only collector/Pages workflow to restore comparison state, collect recipes and publish. Verify
   state recovery, collection diagnostics, unchanged valid observations, public paths, OAuth and bookings. Optional
   recipe details are bounded/cached; missing metadata must not be presented as complete. Never publish test fixtures.
4. Review the real private guild channel, bot identity and minimum administrator `can_post_messages` permission.
   No permission to edit other administrators' posts is needed. Through hidden prompts only:

   ```powershell
   python scripts/telegram_admin.py --config backend/wrangler.toml configure --validate-only
   python scripts/telegram_admin.py --config backend/wrangler.toml configure
   ```

   Keep bot token and numeric channel ID only in Worker secrets. Confirm the production app/callback and stable proposal
   button destinations. Manually review any existing outbox backlog/ambiguous state; do not blindly attach an arbitrary
   message, recreate announcements, clear bindings or replay disabled work. See the existing recovery documentation.
5. Verify the disabled production release, inspect safe diagnostics and obtain explicit owner approval for activation of
   that exact private guild channel. Only then set `TELEGRAM_ENABLED=true` and deploy the same reviewed Worker. A paused
   queue requires a separate reviewed `resume-queue --confirm-reviewed`, preserving deadlines and permission revalidation.
   Observe the next authorized real proposal and same-message booking updates. Opening its link must never book.
6. If delivery fails, disable/deploy again; preserve outbox diagnostics and bookings. Never auto-retry an ambiguous first
   send. Application rollback uses the last known working Worker/frontend while leaving the additive uniqueness index
   intact; do not restore an old D1 backup over newer bookings. Rollout completes only after explicit channel activation
   and verified delivery, not merely a successful local build.
