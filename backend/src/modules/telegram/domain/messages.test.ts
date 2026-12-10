import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as messages from "./messages.ts";

const old = fs.readFileSync(new URL("../../../../telegram.mjs", import.meta.url), "utf8");

test("every announcement string still appears verbatim in the old source", () => {
  const strings = Object.values(messages).filter((value) => typeof value === "string") as string[];
  assert.ok(strings.length >= 14);
  for (const value of strings) assert.ok(old.includes(value), value);
  assert.ok(old.includes(" si è prenotato come "));
  assert.equal(messages.bookedAs("Muriz", "Tank", false), "Muriz si è prenotato come Tank.");
  assert.equal(
    messages.bookedAs("Muriz", "Tank", true),
    "Muriz si è prenotato come Tank. Da riconfermare dopo il cambio di istanza.",
  );
  assert.equal(messages.vacancyText("Healer", "Hall"), "Si è liberato un posto Healer per Hall.");
  assert.ok(old.includes("Si \\u00e8 liberato un posto"));
});
