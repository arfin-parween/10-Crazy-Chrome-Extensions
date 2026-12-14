// Tests for Tab Graveyard.
//   1. Unit: the rules in graveyard-state.js.
//   2. Background: the real background.js in Node, with a fake chrome and a fake clock.
//   3. Pages: the graveyard page and the popup in headless Chrome, talking to
//      the real background.js through the same fake chrome.
//
//   node test/run.mjs                 run everything
//   node test/run.mjs --unit          unit + background only (no Chrome needed)
//   node test/run.mjs --shots <dir>   also save screenshots
//
// Set CHROME to your Chrome/Edge path if it is not found automatically.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : "  → " + detail}`);
}
const section = (name) => console.log(`\n## ${name}`);
const read = (f) => readFileSync(join(root, f), "utf8");

const M = 60 * 1000;
const H = 60 * M;
const D = 24 * H;
const T0 = new Date(2026, 11, 14, 10, 0).getTime();

// ---------------------------------------------------------------- unit
const unit = vm.createContext({ console, URL });
vm.runInContext(read("graveyard-state.js"), unit, { filename: "graveyard-state.js" });
const { TabGraveyard, TG_DEFAULTS, TG_EPITAPHS, TG_MAX_STONES } =
  vm.runInContext("({ TabGraveyard, TG_DEFAULTS, TG_EPITAPHS, TG_MAX_STONES })", unit);
const settings = TabGraveyard.settings();

section("Who can be buried");
{
  const tab = (extra) => ({ id: 1, url: "https://example.com/a", ...extra });
  check("a normal background tab can", TabGraveyard.eligible(tab(), settings));
  check("the tab you're looking at can't", !TabGraveyard.eligible(tab({ active: true }), settings));
  check("pinned tabs can't", !TabGraveyard.eligible(tab({ pinned: true }), settings));
  check("tabs playing sound can't", !TabGraveyard.eligible(tab({ audible: true }), settings));
  check("incognito tabs can't", !TabGraveyard.eligible(tab({ incognito: true }), settings));
  check("chrome:// pages can't", !TabGraveyard.eligible(tab({ url: "chrome://settings/" }), settings));
  check("the extension's own pages can't", !TabGraveyard.eligible(tab({ url: "chrome-extension://abc/graveyard.html" }), settings));
  check("local files can", TabGraveyard.eligible(tab({ url: "file:///C:/notes.html" }), settings));
  const spare = TabGraveyard.settings({ spared: ["example.com"] });
  check("spared sites can't (www. ignored)", !TabGraveyard.eligible(tab({ url: "https://www.example.com/x" }), spare));
  check("nothing can when auto-bury is off", !TabGraveyard.eligible(tab(), TabGraveyard.settings({ enabled: false })));
  check("defaults: 3 days, on, nothing spared", TG_DEFAULTS.buryAfterMinutes === 4320 && TG_DEFAULTS.enabled && TG_DEFAULTS.spared.length === 0);
  check("bad spared value is ignored", Array.isArray(TabGraveyard.settings({ spared: "oops" }).spared));
}

section("Counting idle time");
{
  const tabs = [
    { id: 1, url: "https://a.com", active: true },
    { id: 2, url: "https://b.com" },
    { id: 3, url: "https://c.com" }
  ];
  const seen = TabGraveyard.refreshSeen(tabs, { 1: T0 - D, 2: T0 - 2 * D, 99: T0 - 9 * D }, T0);
  check("the open tab counts as seen now", seen[1] === T0);
  check("other tabs keep their time", seen[2] === T0 - 2 * D);
  check("a tab we've never seen starts now", seen[3] === T0);
  check("closed tabs are forgotten", !(99 in seen));

  const limit = settings.buryAfterMinutes * M;
  const at = (idle) => TabGraveyard.victims([{ id: 2, url: "https://b.com" }], { 2: T0 - idle }, T0, settings).length;
  check("1 ms short of 3 days: safe", at(limit - 1) === 0);
  check("exactly 3 days: buried", at(limit) === 1);
  check("unknown tab is never buried", TabGraveyard.victims([{ id: 5, url: "https://b.com" }], {}, T0, settings).length === 0);

  const next = TabGraveyard.nextToGo(
    [
      { id: 1, url: "https://a.com", active: true },
      { id: 2, url: "https://b.com" },
      { id: 3, url: "https://c.com" },
      { id: 4, url: "https://d.com", pinned: true },
      { id: 5, url: "https://e.com" },
      { id: 6, url: "https://f.com" }
    ],
    { 1: T0, 2: T0 - 2 * D, 3: T0 - 4 * D, 4: T0 - 9 * D, 5: T0 - H, 6: T0 }, T0, settings);
  check("next to go: soonest first", next.map((n) => n.tab.id).join() === "3,2,5", next.map((n) => n.tab.id).join());
  check("next to go: overdue shows 0 left", next[0].leftMs === 0);
  check("next to go: 1 day left", next[1].leftMs === D);

  const restart = TabGraveyard.seedAfterRestart([
    { id: 10, lastAccessed: T0 - 5 * D },
    { id: 11 },
    { id: 12, lastAccessed: T0 + D },
    { id: 13, lastAccessed: T0 - 5 * D, active: true }
  ], T0);
  check("after restart: Chrome's lastAccessed is used", restart[10] === T0 - 5 * D);
  check("after restart: no lastAccessed starts now", restart[11] === T0);
  check("after restart: a time in the future starts now", restart[12] === T0);
  check("after restart: the open tab starts now", restart[13] === T0);
}

section("Epitaphs");
{
  const ep = (url, title = "") => TabGraveyard.epitaph({ url, title }, () => 0);
  const first = (i) => TG_EPITAPHS[i].lines[0];
  const rule = (needle) => TG_EPITAPHS.findIndex((r) => r.lines.some((l) => l.includes(needle)));
  check("YouTube video", ep("https://www.youtube.com/watch?v=x") === first(rule("Later never came")));
  check("YouTube home is not a video", ep("https://www.youtube.com/") !== first(rule("Later never came")));
  check("a tutorial in the title", ep("file:///x/tab.html", "Watch later: 3-hour Rust tutorial") === first(rule("Later never came")));
  check("Stack Overflow", ep("https://stackoverflow.com/questions/1") === first(rule("Copied the answer")));
  check("GitHub", ep("https://github.com/a/b") === first(rule("Starred in spirit")));
  check("a cart", ep("https://shop.example/", "Cart (1 item)") === first(rule("Added to cart")));
  check("'cartoon' is not a cart", ep("https://shop.example/", "Cartoon network") !== first(rule("Added to cart")));
  check("a long read", ep("https://medium.com/@a/b") === first(rule("12 min read")));
  check("docs", ep("https://developer.mozilla.org/en-US/docs/Web") === first(rule("documentation you swore")));
  check("Wikipedia", ep("https://en.wikipedia.org/wiki/Cat") === first(rule("rabbit hole")));
  check("a Google search", ep("https://www.google.com/search?q=x") === first(rule("Searched once")));
  check("LinkedIn", ep("https://www.linkedin.com/feed/") === first(rule("comment on")));
  check("X", ep("https://x.com/someone/status/1") === first(rule("Opened to reply")));
  check("netflix.com is not X", ep("https://www.netflix.com/browse") !== first(rule("Opened to reply")));
  check("anything else gets a general line", TG_EPITAPHS[TG_EPITAPHS.length - 1].lines.includes(ep("https://example.com/")));
  const lines = TG_EPITAPHS.flatMap((r) => r.lines);
  check("every rule has a line", TG_EPITAPHS.every((r) => r.lines.length > 0));
  check("no epitaph is used twice", new Set(lines).size === lines.length);
  check("every epitaph fits on a stone (≤ 55 chars)", lines.every((l) => l.length <= 55), lines.filter((l) => l.length > 55).join(" | "));
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(TabGraveyard.epitaph({ url: "https://example.com/" }));
  check("general lines are picked at random", seen.size > 1);
}

section("Graves");
{
  const s = TabGraveyard.stone({ id: 7, url: "https://www.example.com/a?b=1", title: "  A page  " }, { 7: T0 - 4 * D }, T0, () => 0);
  check("grave keeps url, trimmed title, host without www", s.url === "https://www.example.com/a?b=1" && s.title === "A page" && s.host === "example.com");
  check("grave records last seen and burial time", s.lastSeen === T0 - 4 * D && s.buriedAt === T0);
  check("grave gets an epitaph", typeof s.epitaph === "string" && s.epitaph.length > 0);
  const untitled = TabGraveyard.stone({ id: 8, url: "https://example.com/x", title: "" }, {}, T0);
  check("no title: the url is the name", untitled.title === "https://example.com/x");
  check("local file host", TabGraveyard.host("file:///C:/a.html") === "local file");
  check("bad url host is empty", TabGraveyard.host("not a url") === "");

  const a = { id: "a", url: "https://a.com", buriedAt: 1 };
  const b = { id: "b", url: "https://b.com", buriedAt: 2 };
  const a2 = { id: "a2", url: "https://a.com", buriedAt: 3 };
  const yard = TabGraveyard.addStones([b, a], [a2]);
  check("newest grave first", yard[0].id === "a2");
  check("same page buried twice: one grave", yard.length === 2 && !yard.some((x) => x.id === "a"));
  const many = Array.from({ length: TG_MAX_STONES + 20 }, (_, i) => ({ id: "s" + i, url: "https://x.com/" + i }));
  check(`graveyard is capped at ${TG_MAX_STONES}`, TabGraveyard.addStones([], many).length === TG_MAX_STONES);
  check("remove a grave", TabGraveyard.removeStone(yard, "b").length === 1);
  check("search by title, host or url", TabGraveyard.search([s, b], "EXAMPLE").length === 1 && TabGraveyard.search([s, b], "b.com").length === 1);
  check("empty search shows everything", TabGraveyard.search([s, b], "  ").length === 2);

  const noon = new Date(2026, 11, 14, 12, 0).getTime();
  const g = (t) => TabGraveyard.group({ buriedAt: t }, noon);
  check("buried this morning: Today", g(new Date(2026, 11, 14, 0, 5).getTime()) === "Today");
  check("buried last night: Yesterday", g(new Date(2026, 11, 13, 23, 50).getTime()) === "Yesterday");
  check("buried 5 days ago: This week", g(noon - 5 * D) === "This week");
  check("buried 8 days ago: Earlier", g(noon - 8 * D) === "Earlier");

  check("ago: just now / min / hours / days", [TabGraveyard.ago(20000), TabGraveyard.ago(5 * M), TabGraveyard.ago(H), TabGraveyard.ago(3 * H), TabGraveyard.ago(D), TabGraveyard.ago(4 * D)].join() ===
    "just now,5 min ago,1 hour ago,3 hours ago,1 day ago,4 days ago");
  check("left: 2d 4h / 3h 10m / 45m / now", [TabGraveyard.left(2 * D + 4 * H), TabGraveyard.left(3 * H + 10 * M), TabGraveyard.left(45 * M), TabGraveyard.left(0)].join() ===
    "2d 4h,3h 10m,45m,now");
  check("left rounds up: 30 s left is 1m", TabGraveyard.left(30000) === "1m");

  const st = TabGraveyard.stats({ date: "2000-1-1", buried: 9, revived: 9 }, T0);
  check("daily stats reset on a new day", st.buried === 0 && st.revived === 0 && st.date === TabGraveyard.today(T0));
}

// ---------------------------------------------------------------- background
section("Background (real background.js, fake chrome, fake clock)");
const { makeFakeChrome } = await import(pathToFileURL(join(root, "test/fake-chrome.js")).href).then((m) => m.default || m);

function bootBackground(opts) {
  let now = opts.now ?? T0;
  class FakeDate extends Date {
    constructor(...a) {
      if (a.length) super(...a);
      else super(now);
    }
    static now() {
      return now;
    }
  }
  const chrome = makeFakeChrome(opts);
  const ctx = vm.createContext({ console, URL, Promise, setTimeout, clearTimeout, Date: FakeDate, chrome, importScripts: () => {} });
  vm.runInContext(read("graveyard-state.js"), ctx, { filename: "graveyard-state.js" });
  vm.runInContext(read("background.js"), ctx, { filename: "background.js" });
  const settle = async () => {
    for (let i = 0; i < 100; i++) await new Promise((r) => setTimeout(r, 0));
  };
  return {
    chrome,
    settle,
    advance: (ms) => (now += ms),
    get now() {
      return now;
    },
    local: () => chrome.__areas.local,
    sweep: async () => {
      chrome.__fire("alarms.onAlarm", { name: "tg-sweep" });
      await settle();
    }
  };
}

{
  const bg = bootBackground({
    tabs: [
      { id: 1, url: "https://reading.example/", active: true },
      { id: 2, url: "https://forgotten.example/post", title: "A post I'll read later" },
      { id: 3, url: "https://pinned.example/", pinned: true },
      { id: 4, url: "https://music.example/", audible: true },
      { id: 5, url: "chrome://extensions/" },
      { id: 6, url: "file:///C:/notes.html", title: "notes" }
    ]
  });
  bg.chrome.__fire("runtime.onInstalled", { reason: "install" });
  await bg.settle();
  check("install: sweep alarm every minute", bg.chrome.__log.alarms["tg-sweep"] && bg.chrome.__log.alarms["tg-sweep"].periodInMinutes === 1);
  check("install: every open tab starts counting now", Object.values(bg.local().lastSeen).length === 6 && Object.values(bg.local().lastSeen).every((t) => t === T0));

  bg.advance(2 * D);
  await bg.sweep();
  check("2 days later: nothing buried", bg.chrome.__log.removed.length === 0 && !(bg.local().graveyard || []).length);
  check("the tab you're on stays fresh", bg.local().lastSeen[1] === bg.now);

  bg.advance(D);
  await bg.sweep();
  const removed = bg.chrome.__log.removed.slice().sort().join();
  check("3 days: forgotten tabs buried", removed === "2,6", removed);
  check("pinned, playing, open and chrome:// tabs survive", bg.chrome.__tabs().map((t) => t.id).sort().join() === "1,3,4,5");
  const yard = bg.local().graveyard;
  check("a grave for each buried tab", yard.length === 2 && yard.some((s) => s.title === "A post I'll read later") && yard.some((s) => s.host === "local file"));
  check("graves say when you last saw them", yard.every((s) => s.lastSeen === T0 && s.buriedAt === bg.now));
  const seq = bg.chrome.__log.seq;
  check("graves are saved before tabs close", seq.lastIndexOf("set:graveyard") < seq.findIndex((x) => x.startsWith("remove:")));
  check("badge shows the number of graves", bg.chrome.__log.badge === "2");
  check("today's stats count burials", bg.local().tgStats.buried === 2);
  check("closed tabs leave lastSeen", !(2 in bg.local().lastSeen) && !(6 in bg.local().lastSeen));

  const id = yard.find((s) => s.url.startsWith("https")).id;
  const res = await bg.chrome.runtime.sendMessage({ type: "tg-revive", id });
  await bg.settle();
  check("revive reopens the page in a background tab", bg.chrome.__log.created.length === 1 && bg.chrome.__log.created[0].url === "https://forgotten.example/post" && !bg.chrome.__log.created[0].active);
  check("revive removes the grave", bg.local().graveyard.length === 1 && res && res.graveyard.length === 1);
  check("revive counts in today's stats", bg.local().tgStats.revived === 1);
  check("the revived tab starts counting fresh", bg.local().lastSeen[bg.chrome.__log.created[0] && bg.chrome.__tabs().find((t) => t.url === "https://forgotten.example/post").id] === bg.now);
  check("badge goes down", bg.chrome.__log.badge === "1");

  const again = await bg.chrome.runtime.sendMessage({ type: "tg-revive", id });
  check("reviving a grave twice does nothing", bg.chrome.__log.created.length === 1 && again.graveyard.length === 1);

  await bg.chrome.runtime.sendMessage({ type: "tg-forget", id: bg.local().graveyard[0].id });
  check("forget removes the grave without opening it", bg.local().graveyard.length === 0 && bg.chrome.__log.created.length === 1);
  check("empty graveyard: no badge", bg.chrome.__log.badge === "");
}

{
  // Switching to a tab resets its clock; spared sites and "off" are respected.
  const bg = bootBackground({
    tabs: [
      { id: 1, url: "https://a.example/", active: true },
      { id: 2, url: "https://b.example/" },
      { id: 3, url: "https://www.spared.example/" }
    ],
    sync: { tgSettings: { spared: ["spared.example"] } }
  });
  bg.chrome.__fire("runtime.onInstalled", { reason: "install" });
  await bg.settle();
  bg.advance(2 * D);
  bg.chrome.__activate(2);
  await bg.settle();
  check("switching to a tab resets its clock", bg.local().lastSeen[2] === bg.now);
  bg.chrome.__activate(1);
  await bg.settle();
  bg.advance(2 * D);
  await bg.sweep();
  check("...so it isn't buried 3 days after install", bg.chrome.__log.removed.length === 0);
  check("spared site survives 4 days", bg.chrome.__tabs().some((t) => t.id === 3));
  bg.advance(2 * D);
  await bg.sweep();
  check("but goes 3 days after you last saw it", bg.chrome.__log.removed.join() === "2");
  check("spared site still survives", bg.chrome.__tabs().some((t) => t.id === 3));

  await bg.chrome.storage.sync.set({ tgSettings: { enabled: false } });
  bg.chrome.__setTabs([{ id: 1, url: "https://a.example/", active: true }, { id: 9, url: "https://old.example/" }]);
  await bg.chrome.storage.local.set({ lastSeen: { 1: bg.now, 9: bg.now - 30 * D } });
  await bg.sweep();
  check("auto-bury off: nothing is buried", bg.chrome.__tabs().length === 2);
  const manual = await bg.chrome.runtime.sendMessage({ type: "tg-sweep" });
  check("...not even with 'Bury now'", manual.buried === 0);
}

{
  // A burst of events at once: the queue must not lose any of them.
  const bg = bootBackground({ tabs: [1, 2, 3, 4].map((id) => ({ id, url: `https://t${id}.example/`, active: id === 1 })) });
  bg.chrome.__fire("runtime.onInstalled", {});
  await bg.settle();
  bg.advance(5 * D);
  bg.chrome.__activate(2);
  bg.chrome.__activate(3);
  setTimeout(() => bg.chrome.__fire("alarms.onAlarm", { name: "tg-sweep" }), 0); // in order, like Chrome
  bg.chrome.__activate(1);
  await bg.settle();
  const seen = bg.local().lastSeen;
  check("burst: every tab switch is kept", seen[1] === bg.now && seen[2] === bg.now && seen[3] === bg.now);
  check("burst: only the untouched tab is buried", bg.chrome.__log.removed.join() === "4", bg.chrome.__log.removed.join());
}

{
  // Browser restart: new tab ids, Chrome's lastAccessed fills in.
  const bg = bootBackground({
    tabs: [
      { id: 1, url: "https://a.example/", active: true, lastAccessed: T0 - 9 * D },
      { id: 2, url: "https://b.example/", lastAccessed: T0 - 5 * D },
      { id: 3, url: "https://c.example/", lastAccessed: T0 - H }
    ],
    local: { lastSeen: { 1: T0 - 99 * D, 2: T0 - 99 * D, 77: T0 } }
  });
  bg.chrome.__fire("runtime.onStartup");
  await bg.settle();
  const seen = bg.local().lastSeen;
  check("restart: old ids are dropped", !(77 in seen));
  check("restart: times come from Chrome's lastAccessed", seen[2] === T0 - 5 * D && seen[3] === T0 - H && seen[1] === T0);
  await bg.sweep();
  check("restart: a tab unseen for 5 days goes at the next sweep", bg.chrome.__log.removed.join() === "2");
}

{
  // Same page buried twice keeps one grave; a page that can't reopen keeps its grave.
  const bg = bootBackground({ tabs: [{ id: 1, url: "https://a.example/", active: true }], failCreate: /fail\.example/ });
  bg.chrome.__fire("runtime.onInstalled", {});
  await bg.settle();
  for (const id of [10, 11]) {
    bg.chrome.__setTabs([{ id: 1, url: "https://a.example/", active: true }, { id, url: "https://dup.example/" }]);
    await bg.chrome.storage.local.set({ lastSeen: { 1: bg.now, [id]: bg.now - 4 * D } });
    await bg.sweep();
    bg.advance(H);
  }
  check("the same page buried twice: one grave", bg.local().graveyard.length === 1);
  bg.chrome.__setTabs([{ id: 1, url: "https://a.example/", active: true }, { id: 12, url: "https://fail.example/" }]);
  await bg.chrome.storage.local.set({ lastSeen: { 1: bg.now, 12: bg.now - 4 * D } });
  await bg.sweep();
  const failId = bg.local().graveyard.find((s) => s.url === "https://fail.example/").id;
  const res = await bg.chrome.runtime.sendMessage({ type: "tg-revive", id: failId });
  check("a page that can't reopen keeps its grave", res === null && bg.local().graveyard.some((s) => s.id === failId));
}

// ---------------------------------------------------------------- pages
const chromeBin = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium"
].find((p) => p && existsSync(p));

if (process.argv.includes("--unit")) {
  // skip
} else if (!chromeBin) {
  console.log("\nChrome not found, skipping page tests. Set CHROME=/path/to/chrome");
} else {
  section("Pages (headless Chrome)");
  const work = mkdtempSync(join(tmpdir(), "tg-test-"));
  const base = pathToFileURL(root + "/").href;
  // The real page, plus the fake chrome and the real background.js loaded
  // right before the page's own script.
  function preview(file, pageScript) {
    const html = read(file)
      .replace("<head>", `<head>\n<base href="${base}">`)
      .replace(`<script src="${pageScript}"></script>`,
        ["test/fake-chrome.js", "test/fixtures.js", "test/chrome-stub.js", "background.js", pageScript]
          .map((f) => `<script src="${f}"></script>`).join("\n"))
      .replace("</body>", `<script src="test/driver.js"></script>\n</body>`);
    const out = join(work, file);
    writeFileSync(out, html);
    return pathToFileURL(out).href;
  }
  const yardUrl = preview("graveyard.html", "graveyard.js");
  const popupUrl = preview("popup.html", "popup.js");
  const runChrome = (args, url, budget) =>
    execFileSync(chromeBin, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
      "--allow-file-access-from-files", `--user-data-dir=${join(work, "profile")}`,
      `--virtual-time-budget=${budget}`, ...args, url
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 24 });
  function scenario(url, hash, budget = 8000) {
    const m = runChrome(["--dump-dom"], url + "#" + hash, budget).match(/<pre id="tg-results">(.*?)<\/pre>/s);
    const r = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) : {};
    if (process.env.DEBUG) console.log(hash, JSON.stringify(r));
    return r;
  }

  let r = scenario(yardUrl, "run=yard&stones=demo");
  check("graveyard: 9 graves", r.stones === 9, r.stones);
  check("graveyard: count and tab title", r.count === "9 tabs laid to rest" && r.docTitle === "Tab Graveyard (9)", `${r.count} | ${r.docTitle}`);
  check("graveyard: grouped by burial day", (r.groups || []).join() === "Today,Yesterday,This week,Earlier", JSON.stringify(r.groups));
  check("graveyard: newest grave first", r.firstTitle === "Rust for absolute beginners: full course (3 hours)", r.firstTitle);
  check("graveyard: each grave has an epitaph", (r.epitaphs || []).length === 9 && r.epitaphs[0] === "Watch later. Later never came.", JSON.stringify(r.epitaphs));
  check("graveyard: last seen and burial time", /^Last seen 3 days ago · buried 2 hours ago$/.test(r.firstDates || ""), r.firstDates);
  check("search finds Wikipedia", (r.searchTitles || []).join() === "List of lists of lists - Wikipedia", JSON.stringify(r.searchTitles));
  check("search with no match says so", /No graves match "zzzz"/.test(r.noMatch || ""), r.noMatch);
  check("clearing search shows all again", r.afterClear === 9);
  check("revive: the grave rises", r.rising === true && r.disabledWhileLeaving === true);
  check("revive: page reopens in the background", (r.created || []).length === 1 && r.created[0].url === "https://www.youtube.com/watch?v=rust101" && r.created[0].active === false, JSON.stringify(r.created));
  check("revive: grave is gone", (r.afterRevive || []).length === 8 && !r.afterRevive.includes(r.firstTitle));
  check("revive: toast names the tab", /Rust for absolute beginners.*is back/.test(r.toast || ""), r.toast);
  check("revive: counted and badge updated", r.revivedStat === 2 && r.badgeAfterRevive === "8", `${r.revivedStat} ${r.badgeAfterRevive}`);
  check("forget: grave gone, nothing opened", r.afterForget === 7 && r.createdAfterForget === 1);
  check("forget all asks first", r.armedText === "Sure? Click again" && r.afterOneClick === 7, r.armedText);
  check("forget all: second click empties the yard", /No graves yet/.test(r.emptyText || "") && r.forgetAllHidden === true && r.badgeEnd === "" && r.countEnd === "Nobody here yet");
  check("graveyard: no script errors", (r.errors || []).length === 0, JSON.stringify(r.errors));

  r = scenario(yardUrl, "run=empty&stones=none");
  check("empty graveyard: friendly message", /No graves yet/.test(r.emptyText || "") && r.count === "Nobody here yet", r.emptyText);
  check("empty graveyard: no search or 'Forget all'", r.forgetAllHidden === true && r.searchHidden === true);

  r = scenario(yardUrl, "run=xss&stones=xss");
  check("a page title with HTML shows as plain text", r.titleText === '<img src=x onerror="window.__pwned=1"><b>bold</b>' && r.titleHasElements === 0, r.titleText);
  check("...and runs nothing", r.pwned === 0);

  r = scenario(yardUrl, "run=fail&stones=demo&fail=1");
  check("revive that fails: grave stays, buttons come back", r.kept === true && r.buttonsBack === true && r.notRising === true);
  check("revive that fails: says so", r.toast === "Couldn't reopen that page.", r.toast);

  r = scenario(popupUrl, "run=popup&tabs=demo&stones=demo");
  check("popup: counts open tabs", r.openCount === "7 open tabs", r.openCount);
  check("popup: graveyard button shows the count", r.openLabel === "🪦 Open the graveyard (9)", r.openLabel);
  check("popup: next to go, soonest first", JSON.stringify(r.next) === JSON.stringify([
    "Watch later: system design interview | next sweep",
    "asyncio: Asynchronous I/O | in 1d 0h",
    "A blog post from last week | in 2d 22h"
  ]), JSON.stringify(r.next));
  check("popup: offers to spare the current site", r.spareHidden === false && r.spareLabel === "Never bury example.com", r.spareLabel);
  check("popup: default is 3 days", r.after === "4320");
  check("popup: today's stats", r.today === "Today: 3 buried · 1 revived", r.today);
  check("'Bury now' buries only the overdue tab", (r.removed || []).join() === "5" && r.sweepLabel === "⚰️ Buried 1 tab", `${r.removed} | ${r.sweepLabel}`);
  check("'Bury now' adds its grave", (r.buriedTitles || [])[0] === "Watch later: system design interview" && r.buriedTitles.length === 10);
  check("'Bury now' updates today's stats", r.todayAfter === "Today: 4 buried · 1 revived", r.todayAfter);
  check("spare this site is saved", JSON.stringify(r.spared) === '["example.com"]');
  check("changing the time is saved and keeps spared sites", r.afterSaved === 1 && JSON.stringify(r.sparedKept) === '["example.com"]');
  check("turning auto-bury off says so", (r.nextWhenOff || []).join() === "Auto-bury is off.", JSON.stringify(r.nextWhenOff));
  check("'Open the graveyard' opens the graveyard page", r.openedUrl === "chrome-extension://tab-graveyard/graveyard.html", r.openedUrl);
  check("...and closes the popup", r.closed === true);
  check("popup: no script errors", (r.errors || []).length === 0, JSON.stringify(r.errors));

  const shotsAt = process.argv.indexOf("--shots");
  if (shotsAt > -1) {
    const out = resolve(process.argv[shotsAt + 1] || ".");
    mkdirSync(out, { recursive: true });
    runChrome([`--screenshot=${join(out, "graveyard.png")}`, "--window-size=1200,1000"], yardUrl + "#stones=demo", 3000);
    runChrome([`--screenshot=${join(out, "empty.png")}`, "--window-size=1200,640"], yardUrl + "#stones=none", 3000);
    runChrome([`--screenshot=${join(out, "popup.png")}`, "--window-size=310,520"], popupUrl + "#tabs=demo&stones=demo", 3000);
    console.log(`screenshots saved to ${out}`);
  }
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
