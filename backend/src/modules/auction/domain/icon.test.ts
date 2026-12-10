import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeIcon, encodeIcon, isUnavailableIcon } from "./icon.ts";

test("icon bytes survive a base64 round trip, including the full byte range", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, n) => n);
  assert.deepEqual(decodeIcon(encodeIcon(bytes)), bytes);
  assert.deepEqual(decodeIcon(encodeIcon(new Uint8Array(0))), new Uint8Array(0));
  assert.equal(encodeIcon(Uint8Array.from([104, 105])), "aGk=");
});

test("only a truthy unavailable flag marks an icon as unavailable", () => {
  assert.equal(isUnavailableIcon({ unavailable: true }), true);
  assert.equal(isUnavailableIcon({ type: "image/png", body: "" }), false);
});
