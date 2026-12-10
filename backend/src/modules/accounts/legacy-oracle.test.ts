import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import Legacy from "../../../account.mjs";
import { createTokenSealer } from "./infrastructure/token-sealer.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OLD = fs.readFileSync(path.resolve(HERE, "../../../account.mjs"), "utf8");

function walk(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const production = walk(HERE).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
const readAll = (files: string[]) => files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
const messages = readAll([
  ...production.filter((file) => file.endsWith("/messages.ts")),
  path.resolve(HERE, "../../shared/domain/messages.ts"),
]);
const repository = fs.readFileSync(path.join(HERE, "infrastructure/accounts-repository.ts"), "utf8");

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

function literals(source: string, quote: string, start: RegExp): string[] {
  const pattern = new RegExp(`${quote}((?:[^${quote}\\\\]|\\\\.)*)${quote}`, "g");
  return [...source.matchAll(pattern)].map((match) => match[1] as string).filter((text) => start.test(text));
}

test("every user-facing Italian message of account.mjs still appears verbatim in the messages files", () => {
  const found = [
    ...literals(OLD, '"', /^[A-ZÈ][^"]*\s[^"]*[.;]$/),
    ...literals(OLD, "`", /^Identità verificata; il profilo/),
  ].filter((text) => !text.includes("/") && !text.includes("="));
  assert.ok(found.length >= 40, `found ${found.length}`);
  for (const text of found) {
    const expected = text.replace("${response.status}", "${status}");
    assert.ok(messages.includes(expected.replace(/\\"/g, '"')), `missing: ${text}`);
  }
});

test("every SQL statement of account.mjs is carried over byte for byte into the repository", () => {
  const statements = [
    ...literals(OLD, '"', /^(SELECT|INSERT|UPDATE|DELETE)\b/),
    ...literals(OLD, "`", /^(SELECT|INSERT|UPDATE|DELETE)\b/),
  ].map(normalize);
  assert.ok(statements.length >= 35, `found ${statements.length}`);
  const carried = normalize(repository);
  for (const sql of new Set(statements)) assert.ok(carried.includes(sql), `missing SQL: ${sql}`);
});

test("the cookie names, issuer and profile endpoint did not change", () => {
  const constants = fs.readFileSync(path.join(HERE, "domain/constants.ts"), "utf8");
  for (const value of [
    "__Host-guildbase-session",
    "__Host-guildbase-oauth",
    "https://oauth.battle.net",
    "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US",
  ])
    assert.ok(OLD.includes(value) && constants.includes(value), value);
});

const BNET_TOKEN_KEY = "ab".repeat(32);
const sealer = createTokenSealer({ BNET_TOKEN_KEY });
const legacyEnv = { BNET_TOKEN_KEY };

test("tokens sealed by account.mjs open here and the other way round", async () => {
  const fromLegacy = await Legacy.sealed(legacyEnv, "acct", "refresh", "legacy-token");
  assert.equal(await sealer.open("acct", "refresh", fromLegacy), "legacy-token");
  const fromNew = await sealer.seal("acct", "refresh", "new-token");
  assert.equal(await Legacy.sealed(legacyEnv, "acct", "refresh", fromNew, true), "new-token");
});

test("account.mjs and the sealer reject the same tampered ciphertexts and malformed keys", async () => {
  const sealed = await sealer.seal("acct", "access", "secret");
  const [iv, body] = sealed.split(".") as [string, string];
  const flipped = body.startsWith("A") ? "B" + body.slice(1) : "A" + body.slice(1);
  for (const [accountId, kind, value] of [
    ["other", "access", sealed],
    ["acct", "refresh", sealed],
    ["acct", "access", iv + "." + flipped],
    ["acct", "access", iv],
    ["acct", "access", ""],
  ] as const) {
    await assert.rejects(() => Legacy.sealed(legacyEnv, accountId, kind, value, true), "old");
    await assert.rejects(() => sealer.open(accountId, kind, value), "new");
  }
  for (const key of [undefined, "", "a", "abc", "zz".repeat(32)]) {
    const outcome = async (run: () => Promise<unknown>) =>
      run().then(
        () => "ok",
        (error: Error) => error.name,
      );
    assert.equal(
      await outcome(() => createTokenSealer({ BNET_TOKEN_KEY: key }).seal("acct", "access", "x")),
      await outcome(() => Legacy.sealed({ BNET_TOKEN_KEY: key }, "acct", "access", "x")),
      String(key),
    );
  }
});
