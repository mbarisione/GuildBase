import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { METHOD_NOT_SUPPORTED, REQUEST_INVALID } from "../../../shared/domain/messages.ts";
import * as domain from "../domain/messages.ts";
import * as http from "./messages.ts";

const legacy = fs.readFileSync(new URL("../../../../auction.mjs", import.meta.url), "utf8");
const messages: string[] = [...Object.values(domain), ...Object.values(http), METHOD_NOT_SUPPORTED, REQUEST_INVALID];

test("every user-facing message is copied verbatim from the legacy module", () => {
  for (const message of messages) assert.ok(legacy.includes(`"${message}"`), message);
});

test("every message the legacy module raises exists in the new message files", () => {
  const raised = [...legacy.matchAll(/fail\(\d+, "([^"]+)"\)/g)].map((match) => match[1]);
  assert.equal(new Set(raised).size, messages.length);
  for (const message of raised) assert.ok(messages.includes(String(message)), String(message));
});
