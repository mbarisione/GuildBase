import assert from "node:assert/strict";
import { test } from "node:test";
import { isHexToken, parseCookies, serializeCookie } from "./cookies.ts";

test("cookies keep only name=value pairs, trimmed, and drop pairs whose value contains an equals sign", () => {
  assert.deepEqual(parseCookies(null), {});
  assert.deepEqual(parseCookies(""), {});
  assert.deepEqual(parseCookies("a=1; b=2 ;c="), { a: "1", b: "2", c: "" });
  assert.deepEqual(parseCookies("a=1; token=x=y; flag; b=2"), { a: "1", b: "2" });
  assert.equal(parseCookies("a=1; a=2")["a"], "2");
});

test("only 64 lowercase hex characters are session or flow tokens", () => {
  assert.equal(isHexToken("a".repeat(64)), true);
  assert.equal(isHexToken("a".repeat(63)), false);
  assert.equal(isHexToken("A".repeat(64)), false);
  assert.equal(isHexToken("a".repeat(64) + "\n"), false);
  assert.equal(isHexToken(""), false);
  assert.equal(isHexToken(undefined), false);
  assert.equal(isHexToken(null), false);
});

test("cookies are host-only, secure, http-only and lax", () => {
  assert.equal(
    serializeCookie("__Host-guildbase-session", "abc", 0),
    "__Host-guildbase-session=abc; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
  );
});
