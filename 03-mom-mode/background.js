// Mom Mode background: ticks once a minute, decides when Mummy shows up,
// and speaks her lines out loud. The only writer of the "mom" state.
importScripts("lines.js", "mom-state.js");

const TICK = "mom-tick";
const IDLE_SECONDS = 300; // 5 minutes away from the keyboard = a real break

function ensureAlarm() {
  chrome.alarms.get(TICK, (a) => {
    if (!a) chrome.alarms.create(TICK, { periodInMinutes: 1 });
  });
}
chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  // Tabs that were already open don't get content scripts on install, so
  // "Call Mummy now" would do nothing there until a reload. Inject them now.
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (!/^(https?|file):/.test(tab.url || "")) continue;
      chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: ["lines.js", "mom-state.js", "content.js"] })
        .catch(() => {}); // e.g. the Chrome Web Store, which extensions can't touch
    }
  });
});
chrome.runtime.onStartup.addListener(ensureAlarm);
ensureAlarm();

let queue = Promise.resolve();
function update(change) {
  const run = queue.then(async () => {
    const { mom } = await chrome.storage.local.get("mom");
    const { momSettings } = await chrome.storage.sync.get("momSettings");
    const settings = MomState.settings(momSettings);
    const { state, spoke } = await change(mom, settings, Date.now());
    await chrome.storage.local.set({ mom: state });
    if (spoke) speak(spoke, settings);
    return state;
  });
  queue = run.catch(() => {});
  return run;
}

async function isActive() {
  const idle = await chrome.idle.queryState(IDLE_SECONDS);
  if (idle !== "active") return false;
  try {
    const win = await chrome.windows.getLastFocused();
    return !!(win && win.focused); // you're in VS Code, not Chrome? Doesn't count.
  } catch (_) {
    return false;
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== TICK) return;
  const active = await isActive();
  update((mom, settings, now) => MomState.tick(mom, { now, active, settings }));
});

// ---------- voice ----------
let voicePick = null;
function pickVoice() {
  if (voicePick) return Promise.resolve(voicePick);
  return new Promise((resolve) =>
    chrome.tts.getVoices((voices) => {
      voicePick = momPickVoice(voices || []);
      resolve(voicePick);
    })
  );
}

async function speak(say, settings) {
  if (!settings.voiceOn || !say) return;
  const { voice, useHindi } = await pickVoice();
  chrome.tts.stop();
  chrome.tts.speak(useHindi ? say.hi : say.text, {
    voiceName: voice ? voice.voiceName : undefined,
    lang: voice ? voice.lang : "en-IN",
    rate: 0.95,
    pitch: 1.1
  });
}

// ---------- buttons from the page and the popup ----------
const ACTIONS = {
  "mom-snooze": (mom, settings, now) => MomState.snooze(mom, now, settings),
  "mom-break": (mom, settings, now) => MomState.startBreak(mom, now, settings),
  "mom-urgent": (mom, settings, now) => MomState.endBreakEarly(mom, now, settings),
  "mom-summon": (mom, settings, now) => MomState.summon(mom, now, settings),
  "mom-get": (mom, settings, now) => ({ state: MomState.normalize(mom, now), spoke: null })
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "mom-test-voice") {
    chrome.storage.sync.get("momSettings", ({ momSettings }) => {
      const say = momPickLine(MOM_LINES.day[1], { mins: 60 }, null);
      speak(say, { ...MomState.settings(momSettings), voiceOn: true });
    });
    return;
  }
  const action = msg && ACTIONS[msg.type];
  if (!action) return;
  update(action).then(sendResponse);
  return true;
});
