import { test } from "node:test";
import assert from "node:assert/strict";
import Worker from "../backend/src/testing/legacy/worker.ts";
test("hashed reference partitions and notices are served locally with immutable public caching", async () => {
  const paths = [
    "profession-164.123456abcdef.json",
    "dungeon-the-deadmines.123456abcdef.json",
    "license-allthethings.123456abcdef.txt",
  ];
  for (const name of paths) {
    let seen;
    const env = {
      ASSETS: {
        fetch: async (req) => {
          seen = req;
          return new Response("{}", {
            headers: { "Content-Type": name.endsWith(".json") ? "application/json" : "text/plain" },
          });
        },
      },
    };
    const result = await Worker.fetch(
      new Request("https://api.test/app/data/reference/" + name, {
        headers: { Cookie: "private-session=fixture", Authorization: "Bearer fixture" },
      }),
      env,
      {},
    );
    assert.equal(result.status, 200);
    assert.match(result.headers.get("Cache-Control"), /immutable/);
    assert.equal(new URL(seen.url).pathname, "/data/reference/" + name);
    assert.equal(seen.headers.get("Cookie"), null);
    assert.equal(seen.headers.get("Authorization"), null);
  }
});
test("reference asset allowlist rejects unhashed and unrelated paths", async () => {
  for (const name of ["secrets.json", "profession-164.json", "license-other.123456abcdef.txt"]) {
    let fetched = false;
    const result = await Worker.fetch(
      new Request("https://api.test/app/data/reference/" + name),
      {
        ASSETS: {
          fetch: async () => {
            fetched = true;
            return new Response("{}");
          },
        },
      },
      {},
    );
    assert.equal(result.status, 404);
    assert.equal(fetched, false);
  }
});
