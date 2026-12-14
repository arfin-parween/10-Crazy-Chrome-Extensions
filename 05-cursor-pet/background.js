// Cursor Pet background: adds up today's stats from every tab, and puts the
// pet into tabs that were already open when the extension was installed.
importScripts("pet-state.js");

// Every tab sends its own numbers; one queue adds them up so none are lost.
let queue = Promise.resolve();
function addStats(delta) {
  const run = queue.then(async () => {
    const { cpStats } = await chrome.storage.local.get("cpStats");
    const next = PetState.addStats(cpStats, delta, Date.now());
    await chrome.storage.local.set({ cpStats: next });
    return next;
  });
  queue = run.catch(() => {}); // one failure must not jam the queue
  return run;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "cp-stats") return;
  addStats(msg).then(sendResponse, () => sendResponse(null));
  return true;
});

// Content scripts only arrive in pages loaded after install. Without this,
// the pet wouldn't show up in your open tabs until you reloaded them.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!/^(https?|file):/.test(tab.url || "")) continue;
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ["pet-state.js", "pets.js", "content.js"] })
      .catch(() => {}); // e.g. the Chrome Web Store, which extensions can't touch
  }
});
