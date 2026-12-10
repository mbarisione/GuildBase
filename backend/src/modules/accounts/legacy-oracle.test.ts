import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadOracle, oldStrings, type AccountsOracle } from "../../testing/golden/oracles.ts";
import { ISSUER, OAUTH_FLOW_COOKIE, PROFILE_ENDPOINT, SESSION_COOKIE } from "./domain/constants.ts";
import * as domainMessages from "./domain/messages.ts";
import * as httpMessages from "./http/messages.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const old = loadOracle<AccountsOracle>("accounts");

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

function statements(source: string): string[] {
  const found: string[] = [];
  for (const quote of ['"', "`"]) {
    const pattern = new RegExp(`${quote}((?:[^${quote}\\\\]|\\\\.)*)${quote}`, "g");
    for (const match of source.matchAll(pattern)) {
      if (/^(SELECT|INSERT|UPDATE|DELETE)\b/.test(match[1] as string)) found.push(normalize(match[1] as string));
    }
  }
  return found;
}

test("every user-facing Italian message of the old account module still appears verbatim in the messages files", () => {
  assert.ok(old.messages.length >= 40, `found ${old.messages.length}`);
  for (const text of old.messages) {
    const expected = text.replace("${response.status}", "${status}");
    assert.ok(messages.includes(expected.replace(/\\"/g, '"')), `missing: ${text}`);
  }
});

test("every message constant of the accounts module comes from the old account module", () => {
  const constants = (Object.values({ ...domainMessages, ...httpMessages }) as unknown[]).filter(
    (value): value is string => typeof value === "string",
  );
  assert.ok(constants.length >= 35);
  const literals = oldStrings("account");
  for (const text of constants)
    assert.ok(
      literals.some((literal) => literal.includes(text)),
      `not in the old module: ${text}`,
    );
});

test("every SQL statement of the old account module is carried over byte for byte into the repository", () => {
  assert.ok(old.sql.length >= 35, `found ${old.sql.length}`);
  const carried = normalize(repository);
  for (const sql of old.sql) assert.ok(carried.includes(sql), `missing SQL: ${sql}`);
});

test("every SQL statement of the accounts repository comes from the old account module", () => {
  const written = statements(repository);
  assert.ok(written.length >= 35);
  const frozen = new Set(old.sql);
  for (const sql of written) assert.ok(frozen.has(sql), `not in the old module: ${sql}`);
});

test("the cookie names, issuer and profile endpoint did not change", () => {
  assert.equal(SESSION_COOKIE, "__Host-guildbase-session");
  assert.equal(OAUTH_FLOW_COOKIE, "__Host-guildbase-oauth");
  assert.equal(ISSUER, "https://oauth.battle.net");
  assert.equal(
    PROFILE_ENDPOINT,
    "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US",
  );
});
