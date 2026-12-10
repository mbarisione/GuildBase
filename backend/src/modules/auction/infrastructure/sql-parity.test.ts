import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { loadOracle, type AuctionOracle } from "../../../testing/golden/oracles.ts";

const SQL = /(["`])((?:INSERT|SELECT|UPDATE|DELETE)[^"`]*)\1/g;
const statements = (source: string) => [...source.matchAll(SQL)].map((match) => match[2] as string);

const frozen = loadOracle<AuctionOracle>("auction").sql;
const repository = fs.readFileSync(new URL("./auction-repository.ts", import.meta.url), "utf8");

test("every statement the repository sends is byte-equal to one in the legacy module", () => {
  const written = statements(repository);
  assert.ok(written.length >= 20);
  const known = new Set(frozen);
  for (const sql of written) assert.ok(known.has(sql), sql);
});

test("every statement the legacy module sends is still sent by the repository", () => {
  assert.ok(frozen.length >= 20);
  for (const sql of frozen) assert.ok(repository.includes(sql), sql);
});
