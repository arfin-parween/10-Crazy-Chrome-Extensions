// The only writer of jail state, so ticks from several tabs never race.
importScripts("config.js", "jail-state.js");

let queue = Promise.resolve();

function update(change) {
  const run = queue.then(async () => {
    const { jail } = await chrome.storage.local.get("jail");
    const { settings } = await chrome.storage.sync.get("settings");
    const now = Date.now();
    const next = change(JailState.normalize(jail, now), djSettings(settings));
    await chrome.storage.local.set({ jail: next });
    return next;
  });
  queue = run.catch(() => {}); // one failure must not jam the queue
  return run;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "dj-tick") {
    update((s, settings) => JailState.addTime(s, msg.seconds, settings.limitMinutes * 60)).then(sendResponse);
    return true;
  }
  if (msg.type === "dj-answer") {
    update((s) => JailState.answer(s, msg.correct === true)).then(sendResponse);
    return true;
  }
  if (msg.type === "dj-get") {
    update((s) => s).then(sendResponse);
    return true;
  }
  if (msg.type === "dj-close-tab" && sender.tab) {
    chrome.tabs.remove(sender.tab.id);
  }
});
