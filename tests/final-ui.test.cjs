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


test('optional bosses are collapsed while required bosses stay visible; empty optional groups omitted',()=>{
 const c=app();const guide=c.questGuide({id:'the-deadmines'},{skipReference:true});
 const optional=all(guide,n=>n.tagName==='DETAILS' && n.className==='optional-bosses');
 assert.equal(optional.length,1);assert.equal(optional[0].open,undefined);
 assert.equal(optional[0].children[0].textContent,'Rari');
 assert.match(optional[0].textContent,/Miner Johnson/);
 assert.ok(!optional[0].textContent.includes('Edwin VanCleef'));
 c.MagazGuides.links.fixture={bosses:[{name:'Required',optional:false}],detail_quests:[]};
 assert.equal(all(c.questGuide({id:'fixture'},{skipReference:true}),n=>n.className==='optional-bosses').length,0);
});
test('details use the final in-dungeon objective and preserve separate preparation chains',()=>{
 const c=app();const partition=require('../reference/dungeons/the-deadmines.json');
 c.MagazGuides.links['the-deadmines'].detail_quests=partition.detail_quest_ids.map(id=>({...partition.quests.find(q=>q.id===id),is_chain:partition.detail_chain_ids.includes(id)}));
 const rendered=c.questGuide({id:'the-deadmines'},{skipReference:true});
 const links=all(rendered,n=>n.tagName==='A');
 assert.ok(links.some(n=>n.href==='https://questing.wiki/wow-forever/quests/166/'));
 assert.ok(!links.some(n=>n.href==='https://questing.wiki/wow-forever/quests/65/'));
 assert.equal(partition.detail_quest_ids.filter(id=>id===166).length,1);
 assert.ok(partition.detail_chain_ids.includes(166));
 assert.ok(partition.quests.some(q=>q.id===65));
});
