// Called by the existing isolated HTTPS/OAuth fixture; no real service or remote writes.
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const expected = require("./fixtures/reference-growth.json");
module.exports = async ({ p, q, go, metrics, errors }) => {
  const report = { fixture: true, market_delay_ms: 1200, runs: [], static_views: [] };
  let mode = "fail",
    requests = 0;
  await p.route("**/auction/quotes?**", async (route) => {
    requests++;
    await new Promise((r) => setTimeout(r, 1200));
    if (mode === "fail")
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Servizio non disponibile (fixture)" }),
      });
    const ids = new URL(route.request().url()).searchParams.get("ids").split(",").map(Number);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        favorite_ids: [],
        refresh_needed: false,
        items: ids.map((id) => ({
          id,
          name: "Fixture material " + id,
          kind: "listed",
          copper: 100,
          quantity: 50,
          observed_at: "2026-12-08T10:00:00Z",
          checked_at: new Date().toISOString(),
        })),
      }),
    });
  });
  async function select(who, pid, target) {
    await go(p, "professions");
    await p.locator('[data-profession-page="growth"]').click();
    await p.getByLabel("Osservazione del personaggio", { exact: true }).selectOption(who);
    await p.getByLabel("Professione", { exact: true }).selectOption(pid);
    await p.getByLabel("Obiettivo", { exact: true }).fill(target);
    await p.getByRole("button", { name: "Calcola percorso", exact: true }).waitFor({ state: "visible" });
    await p.waitForFunction(() => !document.querySelector(".growth-form button[type=submit]").disabled);
  }
  await select("2", "164", "120");
  const observe = () => ({
    requests: Object.values(metrics.requests).reduce((a, b) => a + b, 0),
    bytes: Object.values(metrics.stages).reduce((a, b) => a + b.body_bytes, 0),
    upstream: { ...metrics.upstream },
  });
  for (const warm of [false, true]) {
    if (warm) {
      await go(p, "home");
      await select("2", "164", "120");
    }
    const selected = await p.evaluate(() => {
      const form = document.querySelector(".growth-form"),
        selects = form.querySelectorAll("select"),
        id = selects[0].value,
        pid = Number(selects[1].value),
        member = state.data.members.find((m) => String(m.id) === id),
        known = MagazGrowth.knowledge(member, state.data.craftables),
        profession = [...known.primary_professions, ...known.secondary_professions].find((p) => p.id === pid);
      return {
        id,
        pid,
        from: Number(form.querySelector("output").value),
        target: Number(form.querySelector("input[type=number]").value),
        cap: profession.max,
        known_ids: profession.recipes.map((r) => r.id),
        quotes: [...quoteMemory.values()],
      };
    });
    assert.deepEqual(
      selected,
      {
        id: expected.member.id,
        pid: expected.profession_id,
        from: expected.from,
        target: expected.target,
        cap: 225,
        known_ids: [expected.expected_recipe_id],
        quotes: expected.quotes,
      },
      "The deterministic Heavy Grinding Stone fixture must still be selected before calculation",
    );
    const before = observe(),
      start = performance.now();
    await p.getByRole("button", { name: "Calcola percorso", exact: true }).click();
    await p.locator(".growth-known .growth-step").first().waitFor();
    const useful = Math.round(performance.now() - start);
    assert.match(await p.locator(".growth-known").innerText(), /Heavy Grinding Stone/);
    assert.ok((await p.getByRole("link", { name: "Therum Deepforge", exact: true }).count()) > 0);
    assert.ok((await p.locator(".material-tile").count()) > 0);
    assert.ok(useful < 1200, "Useful static route must precede delayed market response");
    await p.waitForFunction(() => document.querySelector(".growth-form").dataset.pricing !== "true");
    assert.match(await p.locator(".growth-status").innerText(), /Prezzi non aggiornati/);
    const after = observe();
    report.runs.push({
      warm,
      useful_ms: useful,
      price_check_ms: Math.round(performance.now() - start),
      fresh_price_ms: null,
      requests: after.requests - before.requests,
      body_bytes: after.bytes - before.bytes,
      quote_requests: requests,
    });
  }
  await select("1", "171", "7");
  await p.getByRole("button", { name: "Calcola percorso", exact: true }).click();
  await p.locator(".growth-known .growth-step").first().waitFor();
  assert.ok((await p.locator(".growth-known .material-tile").count()) > 0);
  // New selection replaces a pending failed price request; the old response cannot restore Burro.
  await select("1", "333", "80");
  await p.getByRole("button", { name: "Calcola percorso", exact: true }).click();
  await p.locator(".growth-known .availability").filter({ hasText: "65" }).first().waitFor();
  assert.match(await p.locator(".growth-known").innerText(), /65.*75/);
  await p.waitForFunction(() => document.querySelector(".growth-form").dataset.pricing !== "true");
  assert.equal(await p.getByLabel("Professione", { exact: true }).inputValue(), "333");
  report.enchanting_gap = "65-75 explicit";
  mode = "success";
  await select("2", "164", "120");
  const freshStart = performance.now();
  await p.getByRole("button", { name: "Calcola percorso", exact: true }).click();
  await p.waitForFunction(() => document.querySelector(".growth-form").dataset.pricing !== "true");
  report.fresh_price_ms = Math.round(performance.now() - freshStart);
  assert.ok(await p.evaluate(() => [...quoteMemory.values()].some((q) => q.observed_at === "2026-12-08T10:00:00Z")));
  for (const width of [390, 1440]) {
    await p.setViewportSize({ width, height: 950 });
    for (const theme of ["light", "dark"]) {
      await p.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  await p.setViewportSize({ width: 390, height: 950 });
  await p.locator("#growth-content").screenshot({ path: "artifacts/checkpoint3/planner-phone.png" });
  await go(p, "dungeons");
  await p.locator("#dungeon-reset").click();
  for (const [id, title] of [
    ["the-deadmines", "The Deadmines"],
    ["razorfen-kraul", "Razorfen Kraul"],
    ["excavation-site-wetlands", "Excavation Site: Wetlands"],
  ]) {
    const card = p.locator('[data-dungeon-id="' + id + '"]');
    await card.getByRole("button", { name: "Dettagli di " + title, exact: true }).click();
    await card.locator(".quest-guide").waitFor();
    if (id !== "excavation-site-wetlands") await card.locator(".quest-guide .dungeon-links").first().waitFor();
    const text = await card.locator(".quest-guide").innerText();
    if (id === "the-deadmines") assert.match(text, /Edwin VanCleef/);
    if (id === "razorfen-kraul") assert.match(text, /Charlga Razorflank/);
    if (id === "excavation-site-wetlands") assert.match(text, /Copertura non disponibile/);
    report.static_views.push({ id, text: text.slice(0, 200) });
    const before = { ...metrics.upstream };
    await card.getByRole("button", { name: "Dettagli di " + title, exact: true }).click();
    await card.getByRole("button", { name: "Dettagli di " + title, exact: true }).click();
    assert.deepEqual(metrics.upstream, before, "Loaded static expansion makes no provider request");
  }
  // A new cold browser context requests the actual hashed profession asset once.
  const before = observe(),
    cold = performance.now();
  await q.goto(new URL("/app/#professions/growth", p.url()).href, { waitUntil: "domcontentloaded" });
  await q.waitForFunction(() => state.data && shared.catalog && shared.me);
  await q.getByLabel("Osservazione del personaggio", { exact: true }).selectOption("2");
  await q.getByLabel("Professione", { exact: true }).selectOption("164");
  await q.waitForFunction(() => !document.querySelector(".growth-form button[type=submit]").disabled);
  const after = observe();
  report.cold_entry = {
    useful_ms: Math.round(performance.now() - cold),
    requests: after.requests - before.requests,
    body_bytes: after.bytes - before.bytes,
  };
  const warmBefore = observe(),
    warmStart = performance.now();
  await go(q, "home");
  await go(q, "professions");
  await q.locator('[data-profession-page="growth"]').click();
  await q.waitForFunction(() => !document.querySelector(".growth-form button[type=submit]").disabled);
  const warmAfter = observe();
  report.warm_entry = {
    useful_ms: Math.round(performance.now() - warmStart),
    requests: warmAfter.requests - warmBefore.requests,
    body_bytes: warmAfter.bytes - warmBefore.bytes,
  };
  assert.deepEqual(errors, []);
  fs.writeFileSync("artifacts/checkpoint3/reference-browser-results.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
};
