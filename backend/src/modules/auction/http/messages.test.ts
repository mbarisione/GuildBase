import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOracle, oldStrings, type AuctionOracle } from "../../../testing/golden/oracles.ts";
import { METHOD_NOT_SUPPORTED, REQUEST_INVALID } from "../../../shared/domain/messages.ts";
import * as domain from "../domain/messages.ts";
import * as http from "./messages.ts";

const old = loadOracle<AuctionOracle>("auction");
const messages: string[] = [...Object.values(domain), ...Object.values(http), METHOD_NOT_SUPPORTED, REQUEST_INVALID];

test("every user-facing message is copied verbatim from the legacy module", () => {
  const literals = new Set(oldStrings("auction"));
  for (const message of messages) assert.ok(literals.has(message), message);
});

test("every message the legacy module raises exists in the new message files", () => {
  assert.ok(old.raisedMessages.length >= 5);
  assert.equal(old.raisedMessages.length, messages.length);
  for (const message of old.raisedMessages) assert.ok(messages.includes(message), message);
});
