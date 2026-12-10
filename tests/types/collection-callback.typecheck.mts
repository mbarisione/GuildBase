// Compile-only contracts: never executed or bundled into the application.
import { pipelineIdentity, readPipelineBody } from "../../backend/collection-callback.mts";
import type { CollectionAuthConfig, ValidatedCollectionClaims } from "../../backend/collection-callback.mts";
const config: CollectionAuthConfig = {
  APP_URL: "https://fixture/app/",
  COLLECTION_REF: "fixture",
  TEST_COLLECTION_KEYS: [],
};
const result: Promise<string> = pipelineIdentity(new Request("https://fixture/collection/pipeline/claim"), config);
void result;
// @ts-expect-error callback authentication requires a real Request
pipelineIdentity("not a request", config);
// @ts-expect-error configured branch must be a string
const invalid: CollectionAuthConfig = { COLLECTION_REF: 42 };
void invalid;
async function untrusted(request: Request): Promise<void> {
  const body = await readPipelineBody(request);
  // @ts-expect-error HTTP JSON must be runtime-validated before property access
  void body.success;
}
void untrusted;
function numeric(claims: ValidatedCollectionClaims): number {
  // @ts-expect-error validated claims cannot silently become string timestamps
  const expiry: string = claims.exp;
  void expiry;
  return claims.exp - claims.iat;
}
void numeric;
