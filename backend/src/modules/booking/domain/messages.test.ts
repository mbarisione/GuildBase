import assert from "node:assert/strict";
import { test } from "node:test";
import * as shared from "../../../shared/domain/messages.ts";
import { appearsInOld, loadOracle, type BookingOracle } from "../../../testing/golden/oracles.ts";
import * as messages from "./messages.ts";

const ELSEWHERE = new Set([
  "Roster temporaneamente non disponibile.",
  "Il roster deve essere aggiornato prima di modificare i gruppi.",
  "Catalogo temporaneamente non disponibile.",
  "Scegli un dungeon valido dal catalogo; per i gruppi occorre una dimensione verificata di cinque giocatori.",
]);

test("every message the old booking route can send is still defined verbatim", () => {
  const old = loadOracle<BookingOracle>("booking").failMessages;
  assert.ok(old.length >= 30);
  const defined = new Set<string>([...Object.values(messages), ...Object.values(shared)]);
  assert.deepEqual(
    old.filter((message) => !defined.has(message) && !ELSEWHERE.has(message)),
    [],
  );
});

test("booking defines no message the old route did not send", () => {
  for (const message of Object.values(messages)) assert.ok(appearsInOld("worker", message), message);
});
