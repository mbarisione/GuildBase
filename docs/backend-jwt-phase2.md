# Backend refactor phase 2: JWT verification (local review)

Base: 847be2614c0bba5ee0c30838f4186b6abf66156c.
Branch: refactor/backend-jwt-phase2. No applicable AGENTS.md was found in the
same repository/ancestor/backend/tests/scripts paths reviewed in phase 1.
Other worktrees and contributor branches are unchanged.

## Token inventory and caller behavior

Only collection pipeline callbacks perform local JWT verification:
`/collection/pipeline/claim` and `/collection/pipeline/finish` use GitHub Actions
OIDC Bearer JWTs. The issuer is fixed to https://token.actions.githubusercontent.com;
public RSA keys come only from its /.well-known/jwks URL, with the existing
one-hour cache, ten-second timeout, and missing-kid refresh. Token-provided
jku/jwk URLs never select a remote key source. TEST_COLLECTION_KEYS remains the
existing fixture-only key seam, projected by phase-1 backendConfig.

Battle.net authorization exchanges a code server-side and authenticates through
https://oauth.battle.net/userinfo using an access token. MAGAZ does not locally
verify a Blizzard id_token. Session/OAuth-state cookies are opaque random
values backed by existing database records. Legacy organizer/invite credentials
and the GitHub dispatch PAT are opaque credentials, not JWT verification paths.
Those flows, cookies, CSRF, encryption and session lifetimes are unchanged.

The callback failure contract stays HTTP 401, no-store JSON with the fixed
Italian message and token/claims/keys/signature phase. No JOSE exceptions,
claims, JWTs or key material are returned/logged. Claim/finish DB work starts
only after verification succeeds; existing lease fencing is unchanged.

## Library and exact policy

Pinned runtime dependency: jose 6.3.1, MIT, zero runtime dependencies.
Pinned build-only dependency: esbuild 0.28.2, MIT. Existing module assembly and
import allowlists remain; esbuild includes JOSE into the same standalone ESM
backend/dist/server/index.js with browser platform and ES2022 target. The build
fails if external imports survive and includes the JOSE MIT notice. No runtime
Node shim, HTTP client replacement or remote infrastructure is introduced.

References:
- https://github.com/panva/jose (supported Node/Web Crypto/Cloudflare runtimes)
- https://github.com/panva/jose/blob/main/docs/jwt/verify/functions/jwtVerify.md
- https://github.com/panva/jose/blob/main/docs/types/interfaces/JWTClaimVerificationOptions.md
- https://esbuild.github.io/api/#platform

JOSE decodeJwt/decodeProtectedHeader replace custom Base64/JSON decoding.
Unverified claims may only reject early; acceptance always requires jwtVerify
and createLocalJWKSet. This keeps invalid claims from causing JWKS lookups.
Library verification explicitly pins issuer, audience and RS256. Required
claims are iss, aud, exp, iat, repository, repository_id, repository_owner_id,
ref, workflow_ref, event_name and run_id. nbf remains optional.

Application constraints preserved:
- Scalar audience equals APP_URL origin + /collection (arrays still rejected).
- Repository mbarisione/GuildBase; repository ID 1477827028, owner ID 161491242.
- Ref refs/heads/COLLECTION_REF; workflow_ref is that repository's
  .github/workflows/update.yml at the same ref; branch default remains main.
- Events schedule or workflow_dispatch; run_id numeric, returned as a string.
- Expiration is strict, including tokens expired by less than 30 seconds.
- iat and optional nbf may be at most 30 seconds ahead; exp-iat <=600 seconds.
JOSE receives clockTolerance 30 for nbf; explicit rejection retains zero
expiration grace and the issuer's existing maximum lifetime policy.

## Intentional validation changes

A bounded fixture probe against the old verifier confirmed acceptance of
numeric-string iat/exp, nonnumeric nbf, and exp earlier than iat. These now fail:
NumericDates must be finite numbers and exp must be strictly after iat.
The focused regressions retain the former accepted evidence in their case names.
JOSE also applies standard protected-header/JWK rules: unknown critical headers
are rejected and embedded attacker keys cannot replace the trusted JWKS.
Valid current GitHub tokens are unaffected. No new sub/typ claim is required.

## Regression alignment and compatibility

Before edits: existing accounts + collection tests passed 32/32 against source
and 32/32 in generated mode. The known coverage gap was that collection tests
import Collection directly. New HTTP-level tests import the actual Worker
selected by GUILDBASE_WORKER_MODULE, passing APP_URL, non-default COLLECTION_REF
and TEST_COLLECTION_KEYS through phase-1 configuration in both modes.

Fixtures freeze Date.now, generate isolated RSA keys in memory and cover valid
manual/scheduled claim + finish, wrong signature, a cryptographically valid but disallowed RS512 token, expiry/skew/lifetime,
claim mismatches/missing fields, key cache/rotation, upstream outage and safe
responses. No real token, private key or credential is stored in the repository.
The bundle-only test evaluates the actual output in a Web-API-only VM realm
without process, Buffer, require or imports, then calls the real fetch entry
point with valid and invalid signatures. Standard structuredClone/typed-array
globals bridge the VM harness; this is not a production polyfill. The first
probe exposed those omitted harness globals; one correction passed.

The npm bundle runner enables Node's experimental VM-module test flag only for
local verification. Production needs no such flag. The JavaScript-quality
workflow's generated test command now reuses that runner, so the new tests
will participate when this branch is reviewed/pushed later. Deployment and
collection schedules/workflows/configurations are unchanged; no CI run was
triggered by this local work.

Final checks:
- npm ci --no-audit --no-fund: passed (clean install from committed lockfile).
- npm run check:backend: passed formatting and actual Worker build; source
  176 passed + one bundle-only sandbox skip; generated Worker 177 passed,
  zero failures. The same 177 cases ran in both modes.
- Final focused JWT checks after strengthening the disallowed-algorithm fixture:
  source 36 passed + one bundle-only skip; generated Worker 37 passed.
- git diff --check: passed.
- Generated bundle: 178,332 bytes, gzip 44,479 bytes; no external imports;
  runtime exports remain cleanup/default/handle. JOSE license included.

No existing auth failure was found; baseline source/bundle each passed 32 tests.
No push, merge, deployment, remote migration, live setting/secret change or
Telegram message was performed. Phase-1 branch remains at its original commit.

 This is local Node/Web Crypto compatibility proof, not a live
Cloudflare/Battle.net/GitHub/Telegram acceptance or a Worker CPU-budget measure.
