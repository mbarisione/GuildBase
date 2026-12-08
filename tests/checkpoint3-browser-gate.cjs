// Built-app regression gate: isolated OAuth/D1 fixture, no real services.
const assert = require("node:assert/strict");
const fs = require("node:fs");
module.exports = async ({ p, q, go, metrics }) => {
  const report = { fixture: true, built_app: true, stages: [] };
  const save = () => fs.writeFileSync("artifacts/checkpoint3/browser-gate.json", JSON.stringify(report, null, 2));
  try {
    await p.route("**/auction/quotes?**", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Prezzi non disponibili (fixture)" }),
      }),
    );
    await go(p, "professions");
    await p.locator('[data-profession-page="growth"]').click();
    await p.getByLabel("Osservazione del personaggio", { exact: true }).selectOption("2");
    await p.getByLabel("Professione", { exact: true }).selectOption("164");
    await p.getByLabel("Obiettivo", { exact: true }).fill("120");
    // Reproduce a late native event for the already rendered final hash.
    await p.evaluate(() =>
      window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: location.href, newURL: location.href })),
    );
    assert.equal(await p.getByLabel("Osservazione del personaggio", { exact: true }).inputValue(), "2");
    await p.waitForFunction(() => !document.querySelector(".growth-form button[type=submit]").disabled);
    await p.getByRole("button", { name: "Calcola percorso", exact: true }).click();
    const known = p.locator(".growth-known");
    await known.locator(".growth-step").first().waitFor();
    const step = known.locator(".growth-step").filter({ hasText: "Heavy Grinding Stone" });
    assert.equal(await step.count(), 1);
    const tile = step.locator(".material-tile");
    // Read the visible quantity and accessible disclosure independently. The item
    // name is intentionally hidden visually until the pill is focused/opened.
    const rendered = {
      recipe: await step.locator(".profession-identity").innerText(),
      crafts: await step.locator(".growth-count").innerText(),
      reagent_tiles: await tile.count(),
      reagents: await tile.evaluateAll((tiles) =>
        tiles.map((t) => ({
          quantity: t.querySelector(".material-quantity")?.innerText,
          accessible_name: t.querySelector(".material-disclosure")?.getAttribute("aria-label"),
          name_text: t.querySelector(".material-name")?.textContent,
          name_visible: !!t.querySelector(".material-name")?.getClientRects().length,
        })),
      ),
    };
    const planner = await p.evaluate(() => {
      const member = MagazGrowth.knowledge(
        state.data.members.find((m) => String(m.id) === "2"),
        state.data.craftables,
      );
      const plan = MagazGrowth.plan(114, 120, member, [...quoteMemory.values()], 164);
      return {
        steps: plan.steps.map((s) => ({
          recipe_id: s.recipe.id,
          spell_id: s.recipe.spell_id,
          output_item_id: s.recipe.item_id,
          crafts: s.crafts,
          materials: s.materials.map((m) => ({ id: m.id, name: m.name, total_quantity: m.total_quantity })),
        })),
        gaps: plan.gaps,
      };
    });
    report.planner = planner;
    report.rendered = rendered;
    save();
    console.log("PLANNER_OUTPUT " + JSON.stringify(planner));
    console.log("RENDERED_REAGENTS " + JSON.stringify(rendered));
    assert.match(rendered.crafts, /^19 creazioni stimate$/);
    assert.equal(rendered.reagent_tiles, 1);
    assert.equal(rendered.reagents[0].quantity, "57");
    assert.equal(rendered.reagents[0].accessible_name, "Heavy Stone");
    const disclosure = tile.getByRole("button", { name: "Heavy Stone", exact: true });
    await disclosure.focus();
    await p.keyboard.press("Enter");
    assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
    assert.equal(await tile.locator(".material-name").isVisible(), true);
    assert.equal(await tile.locator(".material-name").innerText(), "Heavy Stone");
    report.reagent_assertions = "passed";
    report.keyboard_disclosure = "Heavy Stone";
    save();
    await go(q, "auction");
    await q.locator("#auction-search").fill("Light Fea");
    await q.locator("#auction-search").press("Enter");
    const item = q.locator('#auction-results [data-item-id="17056"]');
    await item.waitFor();
    await item.locator(".favorite-star").click();
    await q.locator('#auction-favorites [data-item-id="17056"]').waitFor();
    report.before_logout = await q.evaluate(() => ({
      authenticated: !!shared.me,
      favorites: auction.ids.length,
      results: auction.results.length,
      quotes: quoteMemory.size,
    }));
    save();
    if ((await q.locator("#bnet-entry").getAttribute("aria-expanded")) === "true") await q.keyboard.press("Escape");
    await q.locator("#bnet-entry .account-label").click();
    assert.equal(await q.locator("#bnet-entry").getAttribute("aria-expanded"), "true");
    assert.equal(await q.locator("#header-logout").isVisible(), true);
    report.menu_click_stays_open = true;
    save();
    await q.locator("#header-logout").click();
    await q.waitForFunction(() => !shared.me);
    const sessionState = () =>
      q.evaluate(async () => {
        const r = await fetch("/account/session");
        const data = await r.json();
        return { status: r.status, authenticated: data.authenticated };
      });
    const accountState = () =>
      q.evaluate(() => ({
        authenticated: !!shared.me,
        favorites: auction.ids.length,
        results: auction.results.length,
        quotes: quoteMemory.size,
        selection: state.selection,
        favorite_controls: document.querySelectorAll("[data-auction-toggle]").length,
        dialogs: document.querySelectorAll("dialog[open]").length,
        disabled: document.querySelector("#auction-search").disabled,
        submit_disabled: document.querySelector("#auction-submit").disabled,
        gate: document.querySelector("#auction-gate").innerText,
      }));
    async function guestCheck(phase) {
      // The session endpoint is the first assertion, before optional UI fields.
      const session = await sessionState();
      report[phase] = { session };
      save();
      assert.deepEqual(session, { status: 200, authenticated: false });
      await go(q, "auction");
      await q.locator("#auction-gate").getByRole("button", { name: "Accedi con Battle.net", exact: true }).waitFor();
      const ui = await accountState();
      report[phase].ui = ui;
      save();
      assert.equal(ui.authenticated, false);
      for (const key of ["favorites", "results", "quotes", "favorite_controls", "dialogs"])
        assert.equal(ui[key], 0, key);
      assert.deepEqual(ui.selection.ids, []);
      assert.ok(ui.selection.mainId == null, "Empty selection may omit mainId or set it to null");
      assert.equal(ui.disabled, true);
      assert.equal(ui.submit_disabled, true);
      assert.match(ui.gate, /Accedi con Battle.net/);
      const emitted = [];
      const track = (r) => {
        if (new URL(r.url()).pathname.startsWith("/auction/")) emitted.push(new URL(r.url()).pathname);
      };
      q.on("request", track);
      // Normal guest controls are disabled. Attempt submission through the DOM as
      // well, proving the client guard still prevents authenticated requests.
      await q.evaluate(() => {
        const form = document.querySelector("#auction-search-form");
        form.elements.q.value = "17056";
        form.requestSubmit();
      });
      await q.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      q.off("request", track);
      report[phase].submission_requests = emitted;
      save();
      assert.deepEqual(emitted, []);
      const before = { ...metrics.upstream };
      const api = await q.evaluate(async () => {
        const paths = [
          "/auction/search?q=17056",
          "/auction/quotes?ids=17056",
          "/auction/history/17056",
          "/auction/favorites",
        ];
        const result = [];
        for (const path of paths) {
          const r = await fetch(path, { credentials: "same-origin" });
          const body = await r.json();
          result.push({
            path,
            status: r.status,
            error: body.error,
            has_items: Array.isArray(body.items),
            has_favorites: Array.isArray(body.favorite_ids),
            has_history: Array.isArray(body.points),
          });
        }
        return result;
      });
      report[phase].api = api;
      report[phase].upstream_unchanged = JSON.stringify(metrics.upstream) === JSON.stringify(before);
      save();
      for (const result of api) {
        assert.equal(result.status, 401, result.path);
        assert.equal(result.has_items, false);
        assert.equal(result.has_favorites, false);
        assert.equal(result.has_history, false);
      }
      assert.deepEqual(metrics.upstream, before, "Guest requests must not access the provider");
      console.log("GUEST_" + phase.toUpperCase() + " " + JSON.stringify(report[phase]));
    }
    await guestCheck("after_logout");
    await q.reload({ waitUntil: "networkidle" });
    await guestCheck("after_reload");
    report.duplicate_hash_preserves_burro = true;
    report.result = "passed";
    save();
    console.log("PASS built planner, header logout and signed-out Smazzi gate");
  } catch (error) {
    report.result = "failed";
    report.failure = { name: error.name, message: error.message };
    save();
    console.error("GATE_FAILURE " + JSON.stringify(report));
    throw error;
  }
};
