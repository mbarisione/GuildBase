import assert from "node:assert/strict";
import { test } from "node:test";
import { announcementApp } from "./announcement-url.ts";
import { DEFAULT_APP_URL } from "./constants.ts";

const reason = (settings: Parameters<typeof announcementApp>[0]) => {
  try {
    announcementApp(settings);
  } catch (error) {
    return (error as { reason?: string }).reason;
  }
  return undefined;
};

test("the announcement base prefers TEST_APP_URL, then APP_URL, then the production default", () => {
  assert.equal(announcementApp({}), DEFAULT_APP_URL);
  assert.equal(announcementApp({ APP_URL: "https://example.test/app/" }), "https://example.test/app/");
  assert.equal(
    announcementApp({ APP_URL: "https://example.test/app/", TEST_APP_URL: "https://other.test/app/" }),
    "https://other.test/app/",
  );
});

test("only a plain https /app/ URL is accepted", () => {
  for (const APP_URL of [
    "http://example.test/app/",
    "https://example.test/app",
    "https://example.test/app/?x=1",
    "https://example.test/app/#top",
    "https://user@example.test/app/",
    "https://user:pw@example.test/app/",
    "not a url",
  ])
    assert.equal(reason({ APP_URL }), "app_not_configured", APP_URL);
});

test("the test environment requires an explicit non-production URL", () => {
  assert.equal(reason({ GUILDBASE_ENV: "test" }), "app_not_configured");
  assert.equal(reason({ GUILDBASE_ENV: "test", APP_URL: DEFAULT_APP_URL }), "app_not_configured");
  assert.equal(
    announcementApp({ GUILDBASE_ENV: "test", APP_URL: "https://staging.test/app/" }),
    "https://staging.test/app/",
  );
});
