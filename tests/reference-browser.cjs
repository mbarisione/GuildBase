// Isolated HTTPS/browser acceptance. OAuth is mocked only in this test file;
// no production account, Blizzard token, calendar record or cookie is used.
const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  https = require("node:https"),
  os = require("node:os");
const sourceRoot = path.resolve(process.cwd());
const { once } = require("node:events"),
  { execFileSync } = require("node:child_process");
(async () => {
  const metrics = {
    requests: {},
    upstream: {},
    d1: { reads: 0, writes: 0 },
    stages: {},
    loads: [],
    image: { requests: 0, wire_bytes: 0 },
  };
  const metricStart = performance.now();
  const Telegram = (await import(require("node:url").pathToFileURL(path.join(sourceRoot, "backend/src/testing/legacy/telegram.ts"))))
    .default;
  const { handle } = await import(require("node:url").pathToFileURL(path.join(sourceRoot, "backend/src/testing/legacy/worker.ts"))),
    { localDB } = await import(require("node:url").pathToFileURL(path.join(sourceRoot, "backend/src/testing/legacy/values.ts")));
  const root = sourceRoot,
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "guildbase-auth-fixture-"));
  execFileSync(
    "C:/Program Files/Git/usr/bin/openssl.exe",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      path.join(dir, "key.pem"),
      "-out",
      path.join(dir, "cert.pem"),
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
    ],
    { stdio: "ignore" },
  );
  const data = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/site.json"))),
    catalog = JSON.parse(fs.readFileSync(path.join(root, "dist/data/catalog.json")));
  data.last_success_at = new Date().toISOString();
  data.history = { has_comparison: true };
  data.members[0].name = "Muriz Zone";
  data.members[0].slug = "muriz-zone";
  data.members[1].name = "Burro Loco";
  data.members[1].slug = "burro-loco";
  data.scan.status = "partial";
  data.members[0].race = { id: 3, name: "Dwarf" };
  data.members[0].gender = { type: "MALE" };
  data.members[0].equipment = [
    { slot: "BACK", item_id: 999, name: "Test Cape", item_level: 29 },
    { slot: "HEAD", item_id: 1000, name: "Unresolved Test Hood" },
  ];
  data.item_icons = {
    999: { url: "https://render.worldofwarcraft.com/forever-eu/icons/56/133760.jpg" },
    1000: { url: "https://render.worldofwarcraft.com/forever-eu/icons/56/999999999.jpg" },
  };
  data.members[0].dungeon_evidence = [
    {
      dungeon_id: "hall-of-thanes",
      kind: "boss_statistic",
      statistic_id: 63573,
      name: "Durgen Dirgehammer Kills (Hall of Thanes)",
      count: 3,
      observed_at: "2026-11-22T12:00:00Z",
    },
  ];
  data.members[2].race = { id: 95, name: "High Order Skyborne" };
  data.members[2].gender = { type: "FEMALE" };
  data.members[2].class = { id: 11, name: "Druid", color: "#ff7d0a" };
  let base,
    telegramClock = Date.now(),
    apiNow;
  const env = {
    DB: localDB(":memory:", { clock: () => telegramClock }),
    ORGANIZER_KEY: "fixture-authorized-bootstrap-key-0000000000",
    BLIZZARD_CLIENT_ID: "fixture-client",
    BLIZZARD_CLIENT_SECRET: "fixture-secret",
    BNET_TOKEN_KEY: "ab".repeat(32),
    TEST_ROSTER: data,
    TEST_CATALOG: catalog,
  };
  const originalPrepare = env.DB.prepare.bind(env.DB),
    originalBatch = env.DB.batch.bind(env.DB);
  env.DB.prepare = (sql, ...args) => {
    const wrap = (statement) =>
      new Proxy(statement, {
        get(target, key) {
          if (key === "bind") return (...values) => wrap(target.bind(...values));
          if (["first", "all", "run"].includes(key))
            return async (...values) => {
              metrics.d1[/^\s*SELECT/i.test(sql) ? "reads" : "writes"]++;
              return target[key](...values);
            };
          return target[key];
        },
      });
    return wrap(originalPrepare(sql, ...args));
  };
  env.DB.batch = (statements) => {
    metrics.d1.writes += statements.length;
    return originalBatch(statements);
  };
  env.TEST_BNET_FETCH = async (url, request) => {
    metrics.upstream.blizzard = (metrics.upstream.blizzard || 0) + 1;
    if (url.endsWith("/token"))
      return new Response(
        JSON.stringify({
          access_token: "fixture-" + new URLSearchParams(request.body).get("code"),
          expires_in: 3600,
          scope: "openid wow.profile",
        }),
      );
    const isB = request.headers.Authorization?.endsWith("fixture-b");
    if (url.endsWith("/userinfo"))
      return new Response(
        JSON.stringify({
          sub: isB ? "fixture-user-b" : "fixture-user-a",
          battletag: "FixtureAccountConUnNomeMoltoLungo#1234",
        }),
      );
    return new Response(
      JSON.stringify({
        wow_accounts: [{ id: 1, characters: (isB ? ["2"] : ["1", "3"]).map((id) => ({ id: Number(id) })) }],
      }),
    );
  };
  const telegramKind = process.env.QA_TELEGRAM_TYPE || "supergroup";
  assert.ok(["group", "supergroup", "channel"].includes(telegramKind));
  const telegramMessages = new Map();
  env.TELEGRAM_ENABLED = "true";
  env.TELEGRAM_BOT_TOKEN = "123456:" + "x".repeat(30);
  env.TELEGRAM_CHAT_ID = "-100123456";
  env.TELEGRAM_CHAT_TYPE = telegramKind;
  env.TEST_TELEGRAM_FETCH = async (url, request) => {
    metrics.upstream.telegram = (metrics.upstream.telegram || 0) + 1;
    const method = url.split("/").pop(),
      body = JSON.parse(request.body);
    let result;
    if (method === "getMe") result = { id: 123456, is_bot: true };
    else if (method === "getChat") result = { id: -100123456, type: telegramKind };
    else if (method === "getChatMember")
      result = {
        status: telegramKind === "channel" ? "administrator" : "member",
        can_post_messages: true,
        can_edit_messages: false,
        user: { id: 123456, is_bot: true },
      };
    else {
      const id = body.message_id || 1;
      telegramMessages.set(id, body);
      result = { message_id: id, chat: { id: -100123456 } };
    }
    return Response.json({ ok: true, result });
  };
  const marketFixture = { fail: false };
  const fixtureItems = [
    { item_id: 17056, name: "Light Feather", has_icon: true },
    { item_id: 7067, name: "Elemental Earth", has_icon: true },
    { item_id: 555, name: "Fixture Empty" },
    { item_id: 556, name: "Fixture Unknown" },
    { item_id: 557, name: "Fixture Gold", has_icon: false },
    { item_id: 558, name: "Fixture Copper", has_icon: false },
    { item_id: 2589, name: "Linen Cloth", has_icon: true },
  ];
  env.TEST_AUCTION_FETCH = async (url) => {
    metrics.upstream.auction = (metrics.upstream.auction || 0) + 1;
    if (marketFixture.fail) return new Response("{}", { status: 503, headers: { "Retry-After": "60" } });
    await env.DB.prepare("DELETE FROM auction_gate").run();
    const stamp = new Date().toISOString(),
      house = { house_key: 18, house_id: 110, region: "eu", house_type: "real", name: "Alliance Auction House" };
    if (url.endsWith("/icon"))
      return new Response(fs.readFileSync(path.join(root, "web", "icon-180.png")), {
        headers: { "Content-Type": "image/png" },
      });
    if (url.endsWith("/v1/houses")) return Response.json([house]);
    if (url.includes("/history?"))
      return Response.json({
        house,
        item: { item_id: Number(url.match(/items\/(\d+)/)[1]) },
        resolution: "hour",
        points: Array.from({ length: 35 }, (_, i) => ({
          ts: new Date(Date.now() - (35 - i) * 3600000).toISOString(),
          min_unit: 100 + i,
          quantity: 34,
        })),
      });
    if (url.includes("/items/search?")) {
      const q = new URL(url).searchParams.get("q");
      return Response.json(
        q === "Linen Cloth" || q === "2589"
          ? [fixtureItems.find((i) => i.item_id === 2589)]
          : q === "missing"
            ? []
            : q === "7067" || q === "Elemental Earth"
              ? [fixtureItems[1]]
              : q === "Empty"
                ? [fixtureItems[2]]
                : q === "Unknown"
                  ? [fixtureItems[3]]
                  : q === "Gold"
                    ? [fixtureItems[4]]
                    : q === "Copper"
                      ? [fixtureItems[5]]
                      : [fixtureItems[0]],
      );
    }
    if (url.includes("/market?")) {
      const ids = new URL(url).searchParams.get("ids").split(",").map(Number);
      return Response.json({
        house,
        as_of: stamp,
        rows: fixtureItems
          .filter((m) => ids.includes(m.item_id))
          .map((m) => ({
            item: m,
            current: {
              ts: stamp,
              min_unit:
                m.item_id === 556
                  ? null
                  : m.item_id === 17056
                    ? 282
                    : m.item_id === 557
                      ? 123456
                      : m.item_id === 558
                        ? 73
                        : 4973,
              quantity: m.item_id === 555 ? 0 : m.item_id === 556 ? null : 34,
            },
          })),
      });
    }
    return Response.json(fixtureItems[0]);
  };
  env.TEST_GAME_FETCH = async (url) =>
    new Response(
      JSON.stringify(
        url.includes("site.json") || url.includes("dashboard.json")
          ? data
          : url.includes("dungeons.json") || url.includes("catalog.json")
            ? catalog
            : { version: 1, players: [] },
      ),
      { headers: { "Content-Type": "application/json" } },
    );
  env.ASSETS = {
    fetch: async (request) => {
      const name = new URL(request.url).pathname.slice(1),
        body =
          name === "service.json"
            ? JSON.stringify({ api_url: base, auth_mode: "battlenet" })
            : fs.readFileSync(path.join(root, "dist", name));
      const etag = '"' + require("node:crypto").createHash("sha256").update(body).digest("hex") + '"';
      return new Response(request.headers.get("If-None-Match") === etag ? null : body, {
        status: request.headers.get("If-None-Match") === etag ? 304 : 200,
        headers: {
          ETag: etag,
          "Cache-Control": "public, max-age=0",
          "Content-Type": name.endsWith(".html")
            ? "text/html"
            : name.endsWith(".js")
              ? "application/javascript"
              : name.endsWith(".css")
                ? "text/css"
                : name.endsWith(".svg")
                  ? "image/svg+xml"
                  : name.endsWith(".png")
                    ? "image/png"
                    : name.endsWith(".jpg")
                      ? "image/jpeg"
                      : "application/json",
        },
      });
    },
  };
  const server = https.createServer(
    { key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) },
    async (req, res) => {
      try {
        if (req.url.startsWith("/fixture-provider")) {
          const state = new URL("https://fixture" + req.url).searchParams.get("state");
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(
            `<h1>OAuth fixture</h1><a href="${base}/auth/battlenet/callback?state=${state}&code=a">Consenti account A</a><a href="${base}/auth/battlenet/callback?state=${state}&code=b">Consenti account B</a><a href="${base}/auth/battlenet/callback?state=${state}&error=access_denied">Nega consenso</a>`,
          );
          return;
        }
        const requestPath = new URL(base + req.url).pathname;
        const key = req.method + " " + requestPath.replace(/\/proposals\/[^/]+$/, "/proposals/:id");
        metrics.requests[key] = (metrics.requests[key] || 0) + 1;
        const observedStage = stage;
        const phase = (metrics.stages[observedStage] ||= { requests: 0, server_ms: 0, body_bytes: 0 });
        phase.requests++;
        const requestStart = performance.now();
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const response = await handle(
          new Request(base + req.url, {
            method: req.method,
            headers: req.headers,
            ...(!["GET", "HEAD"].includes(req.method) ? { body: Buffer.concat(chunks) } : {}),
          }),
          env,
          apiNow || new Date(),
        );
        const headers = Object.fromEntries(response.headers);
        const cookies = response.headers.getSetCookie();
        if (cookies.length) headers["set-cookie"] = cookies;
        // Chromium interception does not intercept the later URL in a redirect chain.
        // Only this fixture server substitutes a local, cross-site fake consent host.
        if (req.url.startsWith("/auth/login") && response.status === 302) {
          const state = new URL(headers.location).searchParams.get("state");
          headers.location = `https://oauth.guildbase.test:${server.address().port}/fixture-provider?state=${state}`;
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        phase.server_ms += performance.now() - requestStart;
        phase.body_bytes += bytes.length;
        res.writeHead(response.status, headers);
        res.end(bytes);
      } catch (_) {
        res.writeHead(500);
        res.end();
      }
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "https://127.0.0.1:" + server.address().port;
  env.APP_URL = base + "/app/";
  env.GUILDBASE_ENV = "test";
  const browser = await chromium.launch({
    executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
    args: ["--host-resolver-rules=MAP oauth.guildbase.test 127.0.0.1", "--no-proxy-server"],
  });
  let stage = "setup";
  try {
    const errors = [];
    const contexts = [];
    async function create(width) {
      const c = await browser.newContext({
        ignoreHTTPSErrors: true,
        viewport: { width, height: 950 },
        hasTouch: width < 700,
        isMobile: width < 700,
      });
      contexts.push(c);
      const p = await c.newPage();
      await p.route("https://render.worldofwarcraft.com/forever-eu/icons/56/**", (route) =>
        route.fulfill(
          route.request().url().endsWith("/133760.jpg")
            ? { status: 200, contentType: "image/png", body: fs.readFileSync(path.join(root, "web/icon-180.png")) }
            : { status: 404, body: "" },
        ),
      );
      p.on("pageerror", (e) => {
        errors.push("pageerror");
        console.error("Fixture script error: " + e.message.replace(/https?:\/\/\S+/g, "[URL]"));
      });
      const cdp = await c.newCDPSession(p);
      const imageIds = new Set();
      cdp.on("Network.responseReceived", (e) => {
        if (e.type === "Image") {
          imageIds.add(e.requestId);
          metrics.image.requests++;
        }
      });
      cdp.on("Network.loadingFinished", (e) => {
        if (imageIds.delete(e.requestId)) metrics.image.wire_bytes += e.encodedDataLength;
      });
      await cdp.send("Network.enable");
      await cdp.send("Network.setCookieControls", {
        enableThirdPartyCookieRestriction: true,
        disableThirdPartyCookieMetadata: true,
        disableThirdPartyCookieHeuristics: true,
      });
      const started = performance.now();
      await p.goto(base + "/app/#account", { waitUntil: "networkidle" });
      await p.waitForFunction(() => typeof shared !== "undefined" && shared.catalog && !shared.busy);
      metrics.loads.push({ kind: "cold", width, ms: Math.round(performance.now() - started) });
      if (process.env.QA_METRICS) {
        const started = performance.now();
        await p.reload({ waitUntil: "networkidle" });
        await p.waitForFunction(() => shared.catalog && !shared.busy);
        metrics.loads.push({ kind: "warm", width, ms: Math.round(performance.now() - started) });
      }
      return p;
    }
    async function go(p, route) {
      if (await p.locator("#main-navigation").isHidden()) await p.locator("#sidebar-toggle").click();
      await p.locator("[data-route=" + route + "]").click();
    }
    async function account(p) {
      await p.locator("#bnet-entry").click();
      await p.locator("#account-dropdown a").click();
    }
    async function login(p, account) {
      await p.locator("#bnet-entry").click();
      await p.getByRole("link", { name: "Consenti account " + account, exact: true }).click();
      await p.waitForFunction(() => typeof shared !== "undefined" && !!shared.me);
    }

    data.members[0].primary_professions[0].current = 130;
    data.members[0].primary_professions[0].max = 225;
    data.craftables = [
      {
        recipe_id: 1653,
        name: "Bronze Shortsword",
        profession_id: 164,
        crafted_item: { id: 2850, name: "Bronze Shortsword" },
        crafters: [{ id: "1", name: data.members[0].name }],
      },
    ];
    const readProf = (id) =>
      JSON.parse(fs.readFileSync(path.join(root, "reference/professions", id + ".json"))).recipes;
    const alchemy = readProf(171).find((r) => r.planner_eligible && r.model_start <= 1 && r.grey >= 7);
    const ench = readProf(333).filter(
      (r) =>
        r.id !== 7999 &&
        r.planner_eligible &&
        ((r.model_start <= 60 && r.grey >= 65) || (r.model_start <= 75 && r.grey >= 80)),
    );
    data.members[0].primary_professions = [{ id: 171, name: "Alchemy", current: 1, max: 150 }];
    data.members[0].secondary_professions = [{ id: 333, name: "Enchanting", current: 60, max: 150 }];
    data.members[1].primary_professions = [{ id: 164, name: "Blacksmithing", current: 114, max: 225 }];
    data.craftables = [
      { profession_id: 164, recipe_id: 1868, crafters: [{ id: "2" }] },
      { profession_id: 171, recipe_id: alchemy.id, crafters: [{ id: "1" }] },
      ...ench.map((r) => ({ profession_id: 333, recipe_id: r.id, crafters: [{ id: "1" }] })),
    ];
    const p = await create(390),
      q = await create(1440);
    stage = "built reference acceptance";
    await login(p, "A");
    await login(q, "B");
    await require(
      path.join(
        root,
        process.env.QA_REFERENCE_GATE
          ? "tests/checkpoint3-browser-gate.cjs"
          : process.env.QA_FINAL_UI
            ? "tests/final-ui-browser-journey.cjs"
            : "tests/reference-browser-journey.cjs",
      ),
    )({ p, q, go, metrics, data, base, errors });
    assert.deepEqual(errors, []);
    if (process.env.QA_METRICS) {
      metrics.elapsed_ms = Math.round(performance.now() - metricStart);
      fs.writeFileSync(process.env.QA_METRICS, JSON.stringify(metrics, null, 2));
    }
    console.log("PASS built reference catalog acceptance");
    await Promise.all(contexts.map((c) => c.close()));
  } catch (e) {
    if (
      [
        "loading isolation",
        "auction presentation",
        "shared summary/footer polish",
        "growth presentation polish",
        "dungeon polish",
        "route comparison",
        "five-day and quest walkthrough",
      ].includes(stage)
    )
      console.error(e.stack?.replace(/https?:\/\/\S+/g, "[fixture URL]"));
    console.error(
      "Candidate browser failed at " +
        stage +
        ": " +
        e.name +
        " " +
        e.message.split("\n")[0].replace(/https?:\/\/\S+/g, "[URL]"),
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
    env.DB.close();
    for (const name of ["key.pem", "cert.pem"]) fs.unlinkSync(path.join(dir, name));
    fs.rmdirSync(dir);
  }
})().catch(() => {
  console.error("Candidate harness failed; private details suppressed");
  process.exitCode = 1;
});
