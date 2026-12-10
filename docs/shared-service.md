# Personal shared service

Current production: personal Cloudflare Worker `guildbase-api`, D1 `guildbase`, GitHub `mbarisione/GuildBase`.
Player entry: https://guildbase-api.personal-migration.workers.dev/app/.
No company hosting, organizer-key login or participant-invite login is used in production.
Organizer-key and invite login no longer exist in the code; the only legacy path left is the Battle.net-authenticated
`/account/link-legacy` migration bridge. `ORGANIZERS_ENABLED=false` disables organizer bootstrap and role management.

## Accounts and writes

Battle.net authorization-code login verifies issuer/sub; Forever `wow.profile` discovery establishes character ownership.
Only currently verified guild members can write. First login never grants a role. Preferences choose one displayed
character and synchronize through D1. Browser selections and nicknames never prove ownership.
Host-only Secure/HttpOnly/SameSite=Lax sessions work on `/app/` without third-party cookies. Writes require CSRF and same origin.
[Account details](battlenet-accounts.md).

One group per slot, one seat per participant (including alts), unique role seats, atomic D1 batches and idempotent request IDs
prevent overbooking and double counting. Changing the instance invalidates previous booking confirmations.
Existing reservations keep their original character even after the displayed character changes.

## Proposals and calendar

There is no weekly per-account proposal limit. Historical creation/cancellation audit remains unchanged.
Ownership, slot/role capacity, atomicity and request-id idempotency remain enforced.

The calendar independently shows 14 consecutive slots, every day at 21:00/23:00 Europe/Rome. Each expires exactly
one hour after departure (exclusive boundary). At expiry its counterpart seven local calendar days later enters;
calendar dates rather than 168-hour intervals preserve DST correctness. The API, browser and Telegram proposal links
share this expiry. Existing proposals allow explicit capacity-limited joins during the grace hour; verbal consent
is coordinated by members. Creation still requires a future departure. Retained bookings are never recreated by a
window change. Start times impose no fixed duration.

## Completions and collection

A positive count for a verified final encounter of the specific instance establishes the guild's automatic completion.
The catalog records the final encounter, actual statistic ID/name and Forever-compatible source. Ten of 35 are covered;
no alternative ending is invented. Existing retained evidence is evaluated immediately, not only after another kill.
Unmapped instances and absent statistics stay unknown unless manually confirmed. Explicit zero is distinct from absence.

Positive manual confirmations are preserved. `completion_overrides` stores explicit negative user corrections; these take
precedence over future scans until the user chooses automatic detection or a new manual confirmation. The collector
cannot overwrite that preference. Observation timestamps are not run dates. [Coverage and sources](v1-release.md).

Collection keeps the existing `en_US` locale, below-level-10 availability handling and Moon Nez diagnostics. Failures
preserve valid observations with their original timestamps. Equipment media is a shared, retained item-ID cache;
optional icon failures do not make a valid roster unusable. Rendering uses published JSON and verified CDN images.
The profile `/professions` response includes learned recipes in each tier's `known_recipes`; the public snapshot
groups them by profession and recipe ID in `craftables`, listing every guild character known to craft each recipe.
When the static Forever recipe/item endpoints provide the data, entries also include `crafted_item` (name, WoW
quality, and available combat stats) and `reagents` (item names and quantities). These optional lookups are cached
and request-bounded; unavailable details are omitted rather than blocking roster collection. Combat stats are
collected alongside recipe details and included in the published snapshot, so opening a tooltip makes no API request.

## Retention and deployment

Group/proposal and Telegram outbox history expires 30 days after scheduled departure (`starts_at`), not proposal creation.
Positive confirmations expire 30 days after confirmation; audit and idempotency commands expire 30 days after creation. Sessions, proofs and tokens have
separate cleanup. Negative corrections are account preferences and cascade when the character association is removed.
D1 contains no collector comparison state; no D1 database is published in GitHub artifacts.
Collector state/artifact retention and the public seven-day event window remain unchanged.

Use the ignored personal `backend/wrangler.toml`. Apply pending migrations before Worker deployment; do not recreate or
reset the database. Migration 0004 adds a correction table and audit index without changing bookings or confirmations.
Run tests, deploy with Wrangler, then merge and dispatch the existing GitHub Pages workflow on main.
The workflow recovers comparison state and preserves the last working dashboard on unusable collection output.
[Exact commands and check list](../README.md#personal-deployment).

For a new OAuth client use `python scripts/configure_battlenet.py` locally; hidden prompts validate and upload credentials.
Do not rotate `BNET_TOKEN_KEY` on an existing database or print secrets. The OAuth callback and current domain are unchanged.
