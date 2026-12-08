// Visual/interaction acceptance only; retained local fixture, no real accounts.
const assert = require("node:assert/strict"),
  fs = require("node:fs");
module.exports = async ({ p, go, errors }) => {
  const report = { fixture: true, checks: [], screenshots: [] };
  const save = () => fs.writeFileSync("artifacts/checkpoint3/final-ui.json", JSON.stringify(report, null, 2));
  try {
    // Controlled selection in the isolated browser only, never a remote preference.
    await p.evaluate(() => {
      state.selection = { ids: ["1"], mainId: "1", dismissed: true };
    });
    await go(p, "home");
    const home = p.locator("#home-main .personal-summary .character-card");
    await home.waitFor();
    assert.equal(await home.locator(".character-name").innerText(), "Muriz Zone");
    for (const width of [320, 390, 1440]) {
      await p.setViewportSize({ width, height: 950 });
      for (const theme of ["light", "dark"]) {
        await p.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        const placement = await home.locator(".identity").evaluate((e) => {
          const c = getComputedStyle(e),
            r = e.getBoundingClientRect(),
            n = e.querySelector(".character-name").getBoundingClientRect(),
            icons = e.querySelector(".identity-icons").getBoundingClientRect();
          return {
            display: c.display,
            align: c.alignItems,
            justify: c.justifyContent,
            name_offset: Math.abs(n.x + n.width / 2 - r.x - r.width / 2),
            icon_offset: Math.abs(icons.x + icons.width / 2 - r.x - r.width / 2),
            name_above_icons: n.bottom <= icons.top,
            overflow: document.documentElement.scrollWidth > innerWidth,
          };
        });
        assert.equal(placement.display, "flex");
        assert.equal(placement.align, "center");
        assert.equal(placement.justify, "center");
        assert.ok(placement.name_offset < 2);
        assert.ok(placement.icon_offset < 2);
        assert.ok(placement.name_above_icons);
        assert.equal(placement.overflow, false);
        report.checks.push({ view: "home", width, theme, placement });
      }
    }
    await p.setViewportSize({ width: 390, height: 950 });
    await home.locator("..").getByRole("button", { name: "Dettagli di Muriz Zone", exact: true }).click();
    await p.locator("#personal-details").waitFor();
    assert.equal(await p.locator("#selected-characters .personal-summary .home-compact").count(), 1);
    const progress = p
      .locator("#personal-details .detail-section")
      .filter({ has: p.getByRole("heading", { name: /Progressi osservati/ }) });
    assert.equal(await progress.locator(".freshness,.summary-freshness").count(), 0);
    await go(p, "guild");
    const selection = await p.evaluate(() => JSON.stringify(state.selection));
    await p.locator('#player-groups [data-character-id="2"]').click();
    const dialog = p.locator("#character-dialog");
    await dialog.waitFor();
    assert.equal(await dialog.locator(".personal-summary .home-compact .character-name").innerText(), "Burro Loco");
    assert.equal(
      await dialog
        .locator(".personal-summary .compact-profession")
        .first()
        .innerText()
        .then((s) => s.includes("114")),
      true,
    );
    assert.equal(await dialog.locator(".personal-summary [data-character-id]").count(), 0);
    assert.equal(await p.evaluate(() => JSON.stringify(state.selection)), selection);
    await dialog.screenshot({ path: "artifacts/checkpoint3/final-guild-detail-phone.png" });
    report.screenshots.push("final-guild-detail-phone.png");
    await p.getByRole("button", { name: "Torna a I ragazzi", exact: true }).click();
    await go(p, "professions");
    assert.equal(await p.locator("#profession-list .character-peek,#profession-list .character-tooltip").count(), 0);
    const people = p.locator("#profession-list .profession-person");
    assert.ok((await people.count()) > 0);
    for (const width of [320, 390, 1440]) {
      await p.setViewportSize({ width, height: 950 });
      assert.equal(await people.first().locator(".profession-person-name").isVisible(), true);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    report.checks.push({ view: "scores", static_names: true, popups: 0 });
    // Navigate before resizing; the mobile sidebar reacts asynchronously to
    // matchMedia and may hide a link between go()'s visibility check and click.
    await go(p, "dungeons");
    await p.setViewportSize({ width: 390, height: 950 });
    await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await p.locator("#dungeon-reset").click();
    for (const [id, title, rare] of [
      ["the-deadmines", "The Deadmines", 4],
      ["razorfen-kraul", "Razorfen Kraul", 2],
    ]) {
      const card = p.locator('[data-dungeon-id="' + id + '"]');
      await card.getByRole("button", { name: "Dettagli di " + title, exact: true }).click();
      await card.locator(".quest-guide .dungeon-links").first().waitFor();
      assert.equal(
        await card
          .locator(".dungeon-link-section h3")
          .allTextContents()
          .then((x) => x.join(",")),
        "Boss,Quest",
      );
      assert.equal(await card.locator(".rare-label").count(), rare);
      assert.equal(await card.locator(".optional-marker").count(), 0);
      assert.ok((await card.locator(".rare-label").allTextContents()).every((x) => x === "Raro"));
      assert.equal(
        await card
          .locator(".dungeon-links small")
          .filter({ hasText: /^Alleanza$/ })
          .count(),
        0,
      );
      report.checks.push({ view: id, rare, links: await card.locator(".dungeon-links a").count() });
    }
    await p.screenshot({ path: "artifacts/checkpoint3/final-dungeons-phone.png", fullPage: true });
    await go(p, "auction");
    await p.locator("#auction-search").fill("Light Fea");
    await p.locator("#auction-search").press("Enter");
    const item = p.locator('#auction-results [data-item-id="17056"]');
    await item.waitFor();
    const stamp = item.locator("time.auction-observation");
    await stamp.waitFor();
    const original = { datetime: await stamp.getAttribute("datetime"), text: await stamp.innerText() };
    assert.match(original.text, /^\d{1,2} [\p{L}.]+, \d{2}:\d{2}$/u);
    assert.equal(await item.locator("details.auction-observation").count(), 0);
    const expectedTime = new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(original.datetime));
    assert.ok(original.text.endsWith(expectedTime));
    await item.locator(".favorite-star").click();
    const favorite = p.locator('#auction-favorites [data-item-id="17056"]');
    await favorite.waitFor();
    assert.equal(await favorite.locator("time.auction-observation").getAttribute("datetime"), original.datetime);
    await item.getByRole("button", { name: "Storico prezzi", exact: true }).click();
    const point = item.locator(".history-point").first();
    await point.waitFor();
    await point.focus();
    await point.press("Enter");
    assert.notEqual(await item.locator(".history-selection").getAttribute("data-observed-at"), original.datetime);
    assert.equal(await stamp.getAttribute("datetime"), original.datetime);
    assert.equal(await stamp.innerText(), original.text);
    assert.equal(await favorite.locator("time.auction-observation").getAttribute("datetime"), original.datetime);
    for (const theme of ["light", "dark"]) {
      await p.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await p.screenshot({ path: "artifacts/checkpoint3/final-smazzi-phone.png", fullPage: true });
    report.checks.push({
      view: "auction",
      quote_observation: original,
      history_does_not_change_quote_time: true,
      favorite_same_source_time: true,
    });
    assert.deepEqual(errors, []);
    report.result = "passed";
    save();
    console.log(JSON.stringify(report));
  } catch (error) {
    report.result = "failed";
    report.error = { name: error.name, message: error.message };
    save();
    console.error(JSON.stringify(report));
    throw error;
  }
};
