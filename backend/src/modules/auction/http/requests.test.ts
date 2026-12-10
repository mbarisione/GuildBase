import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuoteIds, parseSearchQuery, readFavoriteCommand } from "./requests.ts";

const post = (body: string) => new Request("https://guildbase.test/auction/favorites", { method: "POST", body });
const failure = (status: number, message: string) => ({ status, message });

test("a favorite command needs a valid item id and a boolean flag", async () => {
  assert.deepEqual(await readFavoriteCommand(post('{"item_id":17056,"saved":true}')), { itemId: 17056, saved: true });
  assert.deepEqual(await readFavoriteCommand(post('{"item_id":1,"saved":false,"account_id":"other"}')), {
    itemId: 1,
    saved: false,
  });
  for (const body of [
    '{"item_id":0,"saved":true}',
    '{"item_id":"1","saved":true}',
    '{"item_id":1,"saved":"yes"}',
    '{"item_id":1}',
    "null",
    "[]",
    '"text"',
    "12",
  ])
    await assert.rejects(readFavoriteCommand(post(body)), failure(400, "Scegli un oggetto valido."), body);
});

test("a favorite body that is invalid JSON or longer than 1,024 characters is a generic bad request", async () => {
  for (const body of ["{", "", "not json", JSON.stringify({ pad: "x".repeat(1100) })])
    await assert.rejects(readFavoriteCommand(post(body)), failure(400, "Richiesta non valida."), body.slice(0, 20));
  const exact = JSON.stringify({ item_id: 5, saved: true, pad: "x".repeat(1024 - 35) });
  assert.equal(exact.length, 1024);
  assert.deepEqual(await readFavoriteCommand(post(exact)), { itemId: 5, saved: true });
  await assert.rejects(readFavoriteCommand(post(exact + " ")), failure(400, "Richiesta non valida."));
});

test("quote ids are deduplicated, positive and at most twenty", () => {
  assert.deepEqual(parseQuoteIds("5,6,5"), [5, 6]);
  assert.deepEqual(parseQuoteIds("2147483647"), [2147483647]);
  const twenty = Array.from({ length: 20 }, (_, n) => n + 1).join(",");
  assert.equal(parseQuoteIds(twenty).length, 20);
  for (const raw of [null, "", "0", "-1", "1.5", "abc", "5,", "5,x", "2147483648", twenty + ",21"])
    assert.throws(() => parseQuoteIds(raw), failure(400, "Elenco materiali non valido."), String(raw));
});

test("a search needs two characters or a numeric id, at most sixty", () => {
  assert.equal(parseSearchQuery("  Light  "), "Light");
  assert.equal(parseSearchQuery("ab"), "ab");
  assert.equal(parseSearchQuery("7"), "7");
  assert.equal(parseSearchQuery("x".repeat(60)), "x".repeat(60));
  for (const raw of [null, "", " ", "a", "x".repeat(61), "1".repeat(61)])
    assert.throws(
      () => parseSearchQuery(raw),
      failure(400, "Inserisci almeno due caratteri o un ID oggetto."),
      String(raw),
    );
});
