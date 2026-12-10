import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const read = (relative: string) => fs.readFileSync(new URL(relative, import.meta.url), "utf8");
const SQL = /(["`])((?:INSERT|SELECT|UPDATE|DELETE)[^"`]*)\1/g;
const statements = (source: string) => [...source.matchAll(SQL)].map((match) => match[2] as string);

const legacy = read("../../../../auction.mjs");
const repository = read("./auction-repository.ts");

test("every statement the repository sends is byte-equal to one in the legacy module", () => {
  const written = statements(repository);
  assert.ok(written.length >= 20);
  for (const sql of written) assert.ok(legacy.includes(sql), sql);
});

test("every statement the legacy module sends is still sent by the repository", () => {
  const original = statements(legacy);
  assert.ok(original.length >= 20);
  for (const sql of original) assert.ok(repository.includes(sql), sql);
});
