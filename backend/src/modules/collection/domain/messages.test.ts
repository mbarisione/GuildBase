import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadOracle, type CollectionOracle } from "../../../testing/golden/oracles.ts";
import * as domainMessages from "./messages.ts";
import { CONFIRMATION_FAILED, dispatchFailed, identityUnverified, LEASE_EXPIRED } from "./messages.ts";

const MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const old = loadOracle<CollectionOracle>("collection");

const sources = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [fs.readFileSync(full, "utf8")] : [];
  });
const SHARED_MESSAGES = fs.readFileSync(path.resolve(MODULE, "../../shared/domain/messages.ts"), "utf8");
const NEW = [...sources(MODULE), SHARED_MESSAGES].join("\n");

test("every user-facing message of the old collection module still exists, verbatim, in the module", () => {
  assert.ok(old.messages.length >= 20);
  for (const message of old.messages) assert.ok(NEW.includes(message), `new source lacks: ${message}`);
});

test("the old source contains no Italian message that this inventory misses", () => {
  assert.ok(old.italianLiterals.length >= 20);
  const known = [...old.messages, ...old.knownPrefixes];
  for (const text of old.italianLiterals)
    assert.ok(
      known.some((message) => message.startsWith(text) || text.startsWith(message)),
      `unlisted: ${text}`,
    );
});

test("every message constant of the module comes from the old collection module", () => {
  const constants = (Object.values(domainMessages) as unknown[]).filter(
    (value): value is string => typeof value === "string",
  );
  assert.ok(constants.length >= 5);
  for (const text of constants) assert.ok(old.messages.includes(text), `not in the old module: ${text}`);
});

test("parameterised messages are built exactly like the old string concatenation", () => {
  assert.equal(dispatchFailed(404), "Avvio raccolta non riuscito (GitHub HTTP 404).");
  assert.equal(identityUnverified("keys"), "Identità della raccolta non verificata (keys).");
  assert.equal(dispatchFailed(404), old.dispatchFailed.prefix + 404 + old.dispatchFailed.suffix);
  assert.equal(identityUnverified("keys"), old.identityUnverified.prefix + "keys" + old.identityUnverified.suffix);
});

test("messages interpolated inside SQL string literals contain no quote character", () => {
  for (const message of [LEASE_EXPIRED, CONFIRMATION_FAILED]) {
    assert.ok(!/['"`\\]/.test(message), message);
    assert.ok(!message.includes("\u2019"), message);
  }
  const repository = fs.readFileSync(path.join(MODULE, "infrastructure/collection-repository.ts"), "utf8");
  const interpolated = [...repository.matchAll(/'\$\{([A-Z_]+)\}'/g)].map((match) => match[1]);
  assert.deepEqual(
    interpolated.filter(
      (name) =>
        ![
          "LEASE_EXPIRED",
          "CONFIRMATION_FAILED",
          "RESULT_KEY_PREFIX",
          "OBSERVED_KEY",
          "SNAPSHOT_KEY_PREFIX",
          "PROBE_KEY_PREFIX",
        ].includes(name as string),
    ),
    [],
  );
});
