import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as messages from "./messages.ts";

const OLD_WORKER = new URL("../../../../worker.mjs", import.meta.url);
const OLD_MESSAGES = /\bfail\(\s*\d+,\s*"((?:[^"\\]|\\.)*)"/g;

const ELSEWHERE = new Set([
  "Servizio condiviso non configurato.",
  "Origine non autorizzata.",
  "Identificatore della richiesta mancante.",
  "Identificatore già usato per una richiesta diversa.",
  "Roster temporaneamente non disponibile.",
  "Il roster deve essere aggiornato prima di modificare i gruppi.",
  "Catalogo temporaneamente non disponibile.",
  "Scegli un dungeon valido dal catalogo; per i gruppi occorre una dimensione verificata di cinque giocatori.",
]);

test("every message the old booking route can send is still defined verbatim", () => {
  const code = fs.readFileSync(OLD_WORKER, "utf8");
  const old = [...code.matchAll(OLD_MESSAGES)].map((match) => JSON.parse(`"${match[1]}"`) as string);
  assert.ok(old.length >= 30);
  const defined = new Set<string>(Object.values(messages));
  assert.deepEqual(
    [...new Set(old)].filter((message) => !defined.has(message) && !ELSEWHERE.has(message)),
    [],
  );
});

test("booking defines no message the old route did not send", () => {
  const code = fs.readFileSync(OLD_WORKER, "utf8");
  for (const message of Object.values(messages)) assert.ok(code.includes(message), message);
});
