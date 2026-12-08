# Shared Blizzard refresh and 15-minute collection

Phone baseline: 62d7c0f, catalog cacc439de2ce. UI/catalog/contributor commits remain in ancestry. Production rollout is authorized after isolated acceptance; do not copy test accounts, bookings, settings, notification data or comparison artifacts to production.

## Pipeline and cost evidence
The previous test asset snapshot was 2026-12-07T08:06:22Z. Latest inspected production snapshot was 2026-12-08T20:25:31Z. Successful scheduled runs on 8 December were created at 07:41:03Z and 20:25:04Z. Both publication paths succeeded; intervening hourly runs are absent from returned run records. GitHub schedule delay/drop versus platform scheduling behavior cannot be established from those records. The test asset freeze was independently confirmed.

Latest workflow: https://github.com/mbarisione/GuildBase/actions/runs/48153512218 . Collection 52 seconds; job 81 seconds. At 96/day this is about 130 runner-minutes/day, about 3,900 per 30 days. Standard GitHub-hosted runners on this public repository are free. Current repo artifact inventory was 1.65 MB; compressed current preview is about 1.39 MB. Publication now retains the newest two Pages artifacts after successful publication, preventing daily artifact multiplication (rough peak three artifacts). Comparison history remains inside the latest guildbase-state artifact, with its existing seven-day artifact expiry and 23-day internal character retention. Other source archives are not pruned. No paid services, billing changes or custom quotas.

References: https://docs.github.com/en/actions/concepts/billing-and-usage ; https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule . Cron is best effort, not a guarantee of exact 15-minute execution. Configured cron is 7,22,37,52 * * * *, manual dispatch retained.

## Shared execution
Header POST /collection/refresh uses the existing first-party account session, CSRF check and verified guild-character ownership. It atomically creates or shares the D1 singleton lease. Each completed explicit click may start another collection irrespective of snapshot age. Ordinary navigation only reads shared snapshots. Smazzi quote refresh is independent.

Only the lease winner dispatches the existing update.yml workflow. Ambiguous dispatch is not blindly repeated. Explicit GitHub rate-limit deadlines are retained. Runners acquire a fenced claim before reading or writing comparison state. Concurrent scheduled/manual runners share the job; delayed runners created before the last completion also share that publication. Execution expires after the job timeout plus safety margin; stale callbacks cannot change newer state or snapshots. The UI shows progress while preserving current data, route and selection, then revalidates the shared published snapshot.

Workflow callbacks use short-lived GitHub OIDC RS256 tokens. Issuer, audience, numeric owner/repository IDs, exact workflow/ref, event, expiry and signature are verified using the official issuer JWKS. No callback secret, Blizzard token or GitHub token enters the browser. Documentation: https://docs.github.com/en/actions/reference/security/oidc .

Test publication stores only current public snapshot/projection/feature in existing collector_metadata, atomically with acknowledgement. Snapshots expire under the 30-day policy. Test comparison artifact is guildbase-state-test, with a first-run read-only real guild baseline allowed. Production retains guildbase-state and normal Pages publication; signed completion verifies the published source timestamp. Versioned revalidation avoids serving an older CDN snapshot after completion. Failed collection/publication leaves last usable observations intact, with carried-forward field times unchanged.

## Owner configuration
Create fine-grained PAT at https://github.com/settings/personal-access-tokens/new : owner mbarisione, GuildBase only, Actions read/write, automatic Metadata read-only. Suggested label MAGAZ collector dispatch and expiry 30 days. Never put its value in chat, arguments or files.

Run python scripts/configure_collection.py --config backend/wrangler.telegram-test.json for test, then --config backend/wrangler.toml for production after test acceptance. Input is hidden, validation is read-only, upload is Wrangler private stdin. Secret name GITHUB_COLLECTION_TOKEN. No dispatch occurs during setup. Token expiry requires replacement through the same command.

Enable COLLECTION_ENABLED=true and pin COLLECTION_REF to catalog/followup-enchanting-drowned-city on test, main on production. Test TELEGRAM_ENABLED=false; production true/channel. No paid broadcasts; auction alerts remain disabled. Apply additive migration 0010_collection.sql only after target verification; apply any older pending release migrations through the existing backup procedure. Do not remove historical bindings or outbox rows. Keep rollback Worker version and restricted D1 backup before production migration.

## Acceptance and rollback
Isolated real acceptance must click from a recent snapshot, prove a second request shares its ID, measure click-to-publication, confirm actual Blizzard requests and inspect the same published result from a second authenticated session. No synthetic bookings or real guild Telegram messages. Live delivery remains for genuine events; proposal, join and vacancy regression tests remain required.

Production rollback: restore recorded prior Worker version and prior main release code/workflow, disable COLLECTION_ENABLED and restore the old cron if required. Leave additive tables/migrations in place; never restore a database dump over newer bookings. Comparison state and last valid publication remain recoverable from their existing artifacts. A configured cron is reported separately from an actual observed scheduled execution.


## Isolated real acceptance
Candidate bf2551c, test Worker 469c1b4a-aefd-4467-a778-2d3987acd7fb, Telegram disabled. Two independently authenticated browser contexts shared request bf72ada3-f0a8-4afc-8b84-283e8a1228aa and workflow run 48162979964. Click-to-publication: 62.9 seconds. An immediate explicit click after completion created a distinct request and workflow run 48163181633: 62.5 seconds, proving there is no 15-minute freshness throttle on explicit collection.

Second session reload read 2026-12-08T21:16:09Z (22:16:09 Europe/Rome), 19 members, Wazza Gana level 38 / Tailoring 120/150 / Enchanting 65/150 with the same new profession observation. Home route and saved character 1840385 remained unchanged. Both runs performed real Blizzard collection, recovered comparison state, saved diagnostics, built and published only isolated D1 snapshots. Production Pages steps were skipped. No test bookings, preference writes, favorites or Telegram posts.

201 JavaScript and 123 generated-Worker tests passed. Python application tests passed except the old migration count; updating the assertion from 11 to 12 for additive migration 0010 and rerunning that affected upgrade test passed. Reference tests, both builds, formatting, public paths and whitespace checks passed. No repeated broad suite after unchanged code.

Production preflight caught a legacy ASSETS directory pointing to ../web. It must use ../dist, like isolated acceptance, so the generated catalog version, projected snapshot and lazy reference partitions are served. The example config is corrected; source code and catalog content are unchanged by this binding correction.
