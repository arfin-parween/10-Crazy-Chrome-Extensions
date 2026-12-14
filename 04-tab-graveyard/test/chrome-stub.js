// Page tests: sets up the fake chrome from the URL hash, then background.js
// runs in the same page, so the graveyard page and popup talk to the real
// background code.
//   #stones=demo|none|xss&tabs=demo&fail=1
(() => {
  // Pretend it's 3 PM on 14 Dec 2026, so "Today" and "Yesterday" don't
  // depend on when the tests run. Time still moves forward normally.
  const realNow = Date.now.bind(Date);
  const shift = new Date(2026, 11, 14, 15, 0).getTime() - realNow();
  Date.now = () => realNow() + shift;

  const q = new URLSearchParams(location.hash.slice(1));
  const now = Date.now();
  let graveyard = [];
  if (q.get("stones") === "demo") graveyard = tgFixtureStones(now);
  if (q.get("stones") === "xss") {
    graveyard = [TabGraveyard.stone(
      { id: 9, url: "https://evil.example/", title: '<img src=x onerror="window.__pwned=1"><b>bold</b>' },
      { 9: now - 4 * 86400000 }, now - 3600000, () => 0
    )];
  }
  const local = { graveyard, tgStats: { date: TabGraveyard.today(now), buried: graveyard.length ? 3 : 0, revived: 1 } };
  let tabs = [{ id: 1, url: "https://example.com/", title: "Example", active: true }];
  if (q.get("tabs") === "demo") {
    const f = tgFixtureTabs(now);
    tabs = f.tabs;
    local.lastSeen = f.lastSeen;
  }
  window.chrome = makeFakeChrome({
    local,
    tabs,
    base: "chrome-extension://tab-graveyard/",
    failCreate: q.get("fail") ? /./ : null
  });
  window.importScripts = () => {}; // graveyard-state.js is already loaded
})();
