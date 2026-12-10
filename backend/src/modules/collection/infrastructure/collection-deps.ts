import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import { sha256Hex } from "../../../shared/infrastructure/web-crypto.ts";
import type { CollectionDeps } from "../application/ports.ts";
import { createCollectionRepository } from "./collection-repository.ts";
import { githubJwks } from "./github-jwks.ts";
import { verifyRs256 } from "./rs256.ts";

export function createCollectionDeps(core: CoreDeps): CollectionDeps {
  return {
    config: core.config,
    repository: createCollectionRepository(core.db),
    http: core.http.collection,
    jwks: core.jwks ?? githubJwks,
    verifyRs256,
    sha256Hex,
    background: core.background,
  };
}
