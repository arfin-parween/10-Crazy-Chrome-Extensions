// Tab Graveyard background: remembers when you last looked at each tab,
// and once a minute buries the ones you've forgotten. The only writer of
// the graveyard.
importScripts("graveyard-state.js");

const SWEEP = "tg-sweep";

function ensureAlarm() {
  chrome.alarms.get(SWEEP).then((a) => {
    if (!a) chrome.alarms.create(SWEEP, { periodInMinutes: 1 });
  });
}

// Every change goes through one queue, so a sweep, a tab switch and a
// "Revive" click can't overwrite each other.
let queue = Promise.resolve();
function update(change) {
  const run = queue.then(async () => {
    const data = await chrome.storage.local.get(["lastSeen", "graveyard", "tgStats"]);
    const { tgSettings } = await chrome.storage.sync.get("tgSettings");
    const now = Date.now();
    const patch = (await change(data, TabGraveyard.settings(tgSettings), now)) || {};
    const { closeTabs, ...save } = patch;
    if (Object.keys(save).length) await chrome.storage.local.set(save);
    // Save the graves first, then close the tabs, so nothing is ever lost.
    if (closeTabs && closeTabs.length) await chrome.tabs.remove(closeTabs).catch(() => {});
    if (save.graveyard) showCount(save.graveyard);
    return { ...data, ...save, buried: closeTabs ? closeTabs.length : 0 };
  });
  queue = run.catch(() => {}); // one failure must not jam the queue
  return run;
}

function showCount(graveyard) {
  const n = graveyard.length;
  chrome.action.setBadgeText({ text: n ? (n > 99 ? "99+" : String(n)) : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#4b5563" });
}

// ---------- remembering when you last looked at a tab ----------
const seenNow = (tabId) =>
  update((d, _s, now) => ({ lastSeen: { ...(d.lastSeen || {}), [tabId]: now } }));

chrome.tabs.onActivated.addListener(({ tabId }) => seenNow(tabId));
chrome.tabs.onCreated.addListener((tab) => seenNow(tab.id));
chrome.tabs.onRemoved.addListener((tabId) =>
  update((d) => {
    const lastSeen = { ...(d.lastSeen || {}) };
    delete lastSeen[tabId];
    return { lastSeen };
  })
);

// Fresh install: the clock starts now for every open tab, so installing it
// doesn't instantly bury a week's worth of tabs.
chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  update(async (d, _s, now) => {
    const tabs = await chrome.tabs.query({});
    showCount(d.graveyard || []);
    return { lastSeen: TabGraveyard.refreshSeen(tabs, {}, now) };
  });
});

// Browser restart: tab ids change, so start over from Chrome's lastAccessed.
chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  update(async (d, _s, now) => {
    const tabs = await chrome.tabs.query({});
    showCount(d.graveyard || []);
    return { lastSeen: TabGraveyard.seedAfterRestart(tabs, now) };
  });
});
ensureAlarm();

// ---------- the sweep ----------
function sweep() {
  return update(async (d, settings, now) => {
    const tabs = await chrome.tabs.query({});
    const lastSeen = TabGraveyard.refreshSeen(tabs, d.lastSeen, now);
    const victims = TabGraveyard.victims(tabs, lastSeen, now, settings);
    if (!victims.length) return { lastSeen };
    const stats = TabGraveyard.stats(d.tgStats, now);
    return {
      lastSeen,
      graveyard: TabGraveyard.addStones(d.graveyard, victims.map((t) => TabGraveyard.stone(t, lastSeen, now))),
      tgStats: { ...stats, buried: stats.buried + victims.length },
      closeTabs: victims.map((t) => t.id)
    };
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SWEEP) sweep();
});

// ---------- messages from the graveyard page and the popup ----------
const ACTIONS = {
  "tg-sweep": () => sweep(),
  "tg-get": () => update(() => ({})),
  "tg-revive": (msg) =>
    update(async (d, _s, now) => {
      const stone = (d.graveyard || []).find((s) => s.id === msg.id);
      if (!stone) return {};
      await chrome.tabs.create({ url: stone.url, active: !!msg.focus });
      const stats = TabGraveyard.stats(d.tgStats, now);
      return {
        graveyard: TabGraveyard.removeStone(d.graveyard, msg.id),
        tgStats: { ...stats, revived: stats.revived + 1 }
      };
    }),
  "tg-forget": (msg) => update((d) => ({ graveyard: TabGraveyard.removeStone(d.graveyard, msg.id) })),
  "tg-forget-all": () => update(() => ({ graveyard: [] }))
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const action = msg && ACTIONS[msg.type];
  if (!action) return;
  action(msg).then(sendResponse, () => sendResponse(null));
  return true;
});
