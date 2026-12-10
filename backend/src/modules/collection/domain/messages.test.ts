import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONFIRMATION_FAILED, dispatchFailed, identityUnverified, LEASE_EXPIRED } from "./messages.ts";

const MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OLD = fs.readFileSync(path.resolve(MODULE, "../../../collection.mjs"), "utf8").replaceAll("\\u00e0", "à");

const sources = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [fs.readFileSync(full, "utf8")] : [];
  });
const SHARED_MESSAGES = fs.readFileSync(path.resolve(MODULE, "../../shared/domain/messages.ts"), "utf8");
const NEW = [...sources(MODULE), SHARED_MESSAGES].join("\n");

const MESSAGES = [
  "Aggiornamento non disponibile. Ultimi dati conservati.",
  "Aggiornamento Blizzard non ancora configurato.",
  "Avvio raccolta non configurato.",
  "Metodo non supportato.",
  "Operazione non disponibile.",
  "È richiesto un personaggio verificato del roster.",
  "Snapshot fuori limite.",
  "Snapshot mancanti.",
  "Snapshot inutilizzabile.",
  "Rilevazione non valida.",
  "Esito raccolta non valido.",
  "Raccolta superata da una nuova richiesta.",
  "Raccolta non più attiva.",
  "Pubblicazione non ancora verificata.",
  "Identificativo raccolta non valido.",
  "Esito della raccolta non disponibile. Riprova per verificare la raccolta attiva.",
  "Tempo massimo della raccolta superato. Ultimi dati conservati.",
  "GitHub temporaneamente al limite. Riprova più tardi.",
  "Raccolta o pubblicazione non riuscita. Ultimi dati conservati.",
  "Conferma della raccolta non riuscita. Ultimi dati conservati; riprova.",
];

test("every user-facing message of the old collection.mjs still exists, verbatim, in the module", () => {
  for (const message of MESSAGES) {
    assert.ok(OLD.includes(message), `old source lacks: ${message}`);
    assert.ok(NEW.includes(message), `new source lacks: ${message}`);
  }
});

test("the old source contains no Italian message that this inventory misses", () => {
  const literals = [...OLD.matchAll(/(?:fail\(\d+,\s*|"|')([A-ZÈ][^"'`\n]*[.)]) ?["']?/g)].map(
    (match) => match[1] as string,
  );
  const italian = literals.filter(
    (text) => /\s/.test(text) && /\.$|\)\.$/.test(text) && !/^(?:SELECT|INSERT|UPDATE|DELETE)/.test(text),
  );
  assert.ok(italian.length >= 20);
  const known = new Set([
    ...MESSAGES,
    "Avvio raccolta non riuscito (GitHub HTTP ",
    "Identità della raccolta non verificata (",
  ]);
  for (const text of italian)
    assert.ok(
      [...known].some((message) => message.startsWith(text) || text.startsWith(message)),
      `unlisted: ${text}`,
    );
});

test("parameterised messages are built exactly like the old string concatenation", () => {
  assert.equal(dispatchFailed(404), "Avvio raccolta non riuscito (GitHub HTTP 404).");
  assert.equal(identityUnverified("keys"), "Identità della raccolta non verificata (keys).");
  assert.ok(OLD.includes('"Avvio raccolta non riuscito (GitHub HTTP " + response.status + ")."'));
  assert.ok(OLD.includes('"Identità della raccolta non verificata (" + phase + ")."'));
});

test("messages interpolated inside SQL string literals contain no quote character", () => {
  for (const message of [LEASE_EXPIRED, CONFIRMATION_FAILED]) {
    assert.ok(!/['"`\\]/.test(message), message);
    assert.ok(!message.includes("\u2019"), message);
  }
  const repository = fs.readFileSync(path.join(MODULE, "infrastructure/collection-repository.ts"), "utf8");
  const interpolated = [...repository.matchAll(/'\$\{([A-Z_]+)\}'/g)].map((match) => match[1]);
  assert.deepEqual(
    interpolated.filter(
      (name) =>
        ![
          "LEASE_EXPIRED",
          "CONFIRMATION_FAILED",
          "RESULT_KEY_PREFIX",
          "OBSERVED_KEY",
          "SNAPSHOT_KEY_PREFIX",
          "PROBE_KEY_PREFIX",
        ].includes(name as string),
    ),
    [],
  );
});
