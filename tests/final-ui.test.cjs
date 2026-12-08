const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs");
function app() {
  const c = vm.createContext({
    module: { exports: {} },
    console,
    URL,
    Date,
    setTimeout,
    clearTimeout,
    AbortSignal,
    location: { pathname: "/app/", hash: "#home" },
  });
  vm.runInContext(fs.readFileSync("web/app.js", "utf8"), c);
  c.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: "",
        children: [],
        attributes: {},
        _text: "",
        set textContent(v) {
          this._text = String(v);
        },
        get textContent() {
          return this._text + this.children.map((n) => n.textContent).join("");
        },
        append(...nodes) {
          this.children.push(...nodes);
        },
        setAttribute(k, v) {
          this.attributes[k] = String(v);
        },
        get classList() {
          return {
            add: (name) => {
              this.className += " " + name;
            },
          };
        },
      };
    },
  };
  c.MagazGuides = JSON.parse(JSON.stringify(require("../web/guides.js")));
  return c;
}
function all(node, predicate) {
  return [...(predicate(node) ? [node] : []), ...node.children.flatMap((n) => all(n, predicate))];
}
test("quote source time is plain, Rome-local and retains the original source instant", () => {
  const c = app();
  for (const [stamp, expected] of [
    ["2026-12-08T02:42:00Z", "8 dic, 03:42"],
    ["2026-06-08T22:42:00Z", "9 giu, 00:42"],
  ]) {
    const time = c.quoteObservation(stamp);
    assert.equal(time.tagName, "TIME");
    assert.equal(time.textContent, expected);
    assert.equal(time.dateTime, stamp);
    assert.ok(time.attributes["aria-label"]);
    assert.equal(time.children.length, 0);
    vm.runInContext("auctionSeries.set(17056,{data:{points:[{observed_at:'2000-01-01T00:00:00Z'}]}})", c);
    assert.equal(c.quoteObservation(stamp).textContent, expected);
  }
  assert.equal(c.quoteObservation(null).textContent, "Data non disponibile");
});
test("boss rows keep only names, with optional metadata, links and quest faction selection preserved", () => {
  const c = app(),
    before = JSON.stringify(c.MagazGuides);
  for (const [id, count, prep] of [
    ["the-deadmines", 4, 8],
    ["razorfen-kraul", 2, 3],
  ]) {
    const guide = c.questGuide({ id }, { skipReference: true });
    assert.equal(all(guide, (n) => n.className === "rare-label").length, 0);
    assert.ok(all(guide, (n) => n.className === "rare-label").every((n) => n.textContent === "Raro"));
    assert.equal(all(guide, (n) => n.className === "optional-marker").length, 0);
    assert.ok(all(guide, (n) => n.tagName === "A").length > count);
    assert.equal(all(guide, (n) => n.tagName === "SMALL" && n.textContent === "Alleanza").length, 0);
    const quests = c.preparationQuests(c.MagazGuides.links[id]);
    assert.equal(quests.length, prep);
    assert.ok(quests.every((q) => ["Alliance", "Both"].includes(q.faction) && q.faction_verified));
  }
  assert.equal(JSON.stringify(c.MagazGuides), before);
  c.MagazGuides.links.fixture = {
    partial: false,
    bosses: [{ name: "Marked", optional: true }, { name: "Normal", optional: false }, { name: "Unknown" }],
    quests: [],
  };
  assert.equal(
    all(c.questGuide({ id: "fixture" }, { skipReference: true }), (n) => n.className === "rare-label").length,
    0,
  );
});
