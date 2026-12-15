# Backend refactor phase 3: incremental TypeScript (local review)

Base: ffbf182457706fbef15ba948a9d8327a4edcf2d5.
Branch: refactor/backend-typescript-phase3. Phase 1/2 review notes were read;
no applicable AGENTS.md exists in the same repository/ancestor/service paths.
Other worktrees, contributor changes and earlier refactor branches are preserved.

## Smallest migrated boundary

backend/collection-callback.mts contains the shared authentication and JSON
request-envelope boundary used by both /collection/pipeline/claim and /finish.
It is extracted from collection.mjs; SQL, leases, command handlers, publication,
account/session behavior and query structure stay in JavaScript unchanged.
The existing Collection.pipelineIdentity export delegates to this same module,
so helper tests and real HTTP routes exercise the migration.

The strict types cover Request inputs, Promise<string> identity output,
CollectionAuthConfig (APP_URL, COLLECTION_REF, TEST_COLLECTION_KEYS), JWK cache,
unknown upstream JWKS documents, and normalized ValidatedCollectionClaims.
Identifier coercion and all phase-2 issuer/audience/ref/repository/event/RS256,
expiry/skew/lifetime/critical-header rules remain unchanged.

HTTP JSON is explicitly CollectionCallbackBody = unknown. JSON parsing and the
5,500,000-character limit remain runtime operations; existing claim/finish field
and snapshot validators remain authoritative. Types do not pretend arbitrary
HTTP data is already a validated command. New HTTP regressions retain the same
400 for nonboolean success, 413 for oversized input and existing generic 503
for malformed JSON/null input. JWT failures retain their fixed safe 401 format.
JOSE still validates JWK contents, usage and signatures after JSON shape guards.

## Compiler and coexistence

TypeScript 7.0.2 is pinned as a development-only npm dependency. The existing
JOSE and esbuild versions are unchanged. backend/tsconfig.json checks only the
migrated module and compile-only contract fixtures, with strict,
noUncheckedIndexedAccess, exactOptionalPropertyTypes, isolatedModules,
verbatimModuleSyntax, erasableSyntaxOnly and noEmit. allowJs/checkJs:false permit
imports from the unchanged central JavaScript configuration without attempting
to type-check the entire application. No any, ts-ignore or ts-nocheck escape
was added to the migrated code.

npm run typecheck:backend runs tsc --project backend/tsconfig.json and is now
part of npm run check:backend. Formatting includes .mts. The local CI file adds
this same type-check step; it has not been pushed or run remotely.
Compile-only tests reject invalid request/config inputs, string dates in
validated claims and direct property access on unvalidated HTTP bodies.

## Build constraints found

- The package intentionally has no type:module because existing JavaScript
  consumers include CommonJS. .mts makes the new module explicitly ESM without
  changing that package contract. Node 24 (the existing local/CI baseline)
  strips erasable TypeScript for source tests; no ts-node/tsx loader is added.
- The previous manual module assembly cannot parse TypeScript. It now imports
  the explicit .mts boundary into the existing esbuild graph. Central config is
  also imported once, rather than duplicated between assembly and the new
  module. Existing dependency allowlists, browser/ES2022 target, standalone
  backend/dist/server/index.js exports and JOSE license notice are preserved.
- Standard DOM RequestInit has no Cloudflare cf.cacheTtl field. A local
  intersection type documents the existing fetch option, without broad Worker
  type packages or changes to the HTTP client.
- TypeScript itself emits nothing. esbuild erases types for distribution and
  fails if external imports survive. No compiler or TS runtime ships to Worker.

## Verification

Focused checks passed: strict type-check; 49 source tests plus one bundle-only
skip; all 38 generated-Worker JWT/callback cases, including the Web-API-only VM
execution without Node globals. Both real HTTP entry points and the source
helper call the migrated module. The only initial compiler issue was the
Cloudflare fetch option above; one explicit local type fixed it.

Final results:
- npm ci --no-audit --no-fund: passed; lockfile includes pinned TypeScript 7.0.2.
- npm run check:backend: passed dedicated strict type-check, backend formatting,
  source regression suite, standalone build and generated-Worker suite.
- Source: 177 passed, one generated-sandbox-only skip, zero failures.
- Generated Worker: all 178 cases passed, zero skips/failures.
- git diff --check: passed.
- Bundle: 179,451 bytes; gzip 44,760 bytes; same runtime exports, no external
  imports. TypeScript remains a development-only dependency.

JWKS HTTP documents are treated as unknown and shape-checked before storing
typed cache entries; JOSE continues to validate the actual key material.
Malformed-provider responses still produce the existing safe 401.

The first final-check attempt stopped at formatting before running tests; the
one formatting correction was applied and the checks resumed. No broad suite
or clean install was repeated without a concrete reason.

No push, merge, deployment, remote migration, remote setting/secret change,
production write or Telegram message was performed. Live runtime acceptance
and wider migration of handler/DB types remain separate future work.
