import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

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
const messages = readAll(production.filter((file) => file.endsWith("/messages.ts")));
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
