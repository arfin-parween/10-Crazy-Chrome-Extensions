// Page to Podcast background. The only part that sees the API key.
//   toolbar icon or right-click ──► extract.js reads the article in that tab
//        ──► saved for the player (storage.session) ──► player.html opens
//   player ──port "podcast"──► saved episode? ──► free
//                          └─► Claude writes the script (streaming)
//          ◄── "start", "text", "text", ..., "done" or "error" ──┘
importScripts("vendor/anthropic.js", "podcast-core.js");
const { Anthropic } = AnthropicSDK;

// Tests point this at a local server. In the extension it's unset.
const API_BASE = self.__PTP_API_BASE__;
const MENU_ID = "ptp-page";
const MAX_JOBS = 20;

function client(apiKey) {
  // The key lives in this browser only and goes only to api.anthropic.com.
  // The SDK refuses to run in a browser-like place unless told it's on purpose.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, ...(API_BASE ? { baseURL: API_BASE } : {}) });
}

// Turn any failure into a short code the player knows how to explain.
function explain(err) {
  if (err instanceof Anthropic.AuthenticationError) return { code: "bad-key" };
  if (err instanceof Anthropic.PermissionDeniedError) return { code: "forbidden" };
  if (err instanceof Anthropic.RateLimitError) return { code: "rate-limit" };
  if (err instanceof Anthropic.BadRequestError) return { code: "bad-request", detail: err.message };
  if (err instanceof Anthropic.APIConnectionError) return { code: "offline" };
  if (err instanceof Anthropic.APIError && err.status >= 500) return { code: "busy", status: err.status };
  if (err instanceof Anthropic.APIError) return { code: "api", status: err.status, detail: err.message };
  return { code: "unknown", detail: String((err && err.message) || err) };
}

// ---------- reading the page and opening the player ----------
// Each request is a "job": what was read from the page, kept in session
// storage (gone when the browser closes) for the player tab to pick up.
let jobWrites = Promise.resolve();
function saveJob(id, job) {
  jobWrites = jobWrites.then(async () => {
    const { jobs = [] } = await chrome.storage.session.get("jobs");
    const keep = jobs.concat(id);
    const drop = keep.splice(0, Math.max(0, keep.length - MAX_JOBS));
    if (drop.length) await chrome.storage.session.remove(drop.map((d) => "job:" + d));
    await chrome.storage.session.set({ jobs: keep, ["job:" + id]: { ...job, at: Date.now() } });
  });
  return jobWrites;
}

async function capture(tab) {
  if (!tab || tab.id == null) return;
  const id = crypto.randomUUID();
  let job;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extract.js"] });
    const checked = PodcastCore.article(res && res.result);
    job = checked.ok ? { article: checked.article } : { error: { code: checked.reason, words: checked.words }, article: { title: tab.title || "", url: tab.url || "" } };
  } catch (_) {
    // chrome:// pages, the Web Store, PDFs in the viewer: no scripts allowed.
    job = { error: { code: "cant-read" }, article: { title: tab.title || "", url: tab.url || "" } };
  }
  await saveJob(id, job);
  await chrome.tabs.create({ url: chrome.runtime.getURL("player.html#" + id), index: (tab.index || 0) + 1, openerTabId: tab.id });
  return id;
}

// ---------- saved episodes: one per article, model, language and length ----------
let cacheWrites = Promise.resolve();
async function saved(key) {
  const { ptpCache } = await chrome.storage.local.get("ptpCache");
  return (ptpCache && ptpCache[key]) || null;
}
function remember(key, entry) {
  cacheWrites = cacheWrites.then(async () => {
    const { ptpCache = {} } = await chrome.storage.local.get("ptpCache");
    ptpCache[key] = { ...entry, at: Date.now() };
    const keys = Object.keys(ptpCache).sort((a, b) => ptpCache[a].at - ptpCache[b].at);
    for (const old of keys.slice(0, Math.max(0, keys.length - PTP_CACHE_SIZE))) delete ptpCache[old];
    await chrome.storage.local.set({ ptpCache });
  });
  return cacheWrites;
}

// ---------- writing the episode ----------
async function writeEpisode(port, msg) {
  let closed = false;
  let stream = null;
  const send = (m) => {
    if (!closed) port.postMessage(m);
  };
  port.onDisconnect.addListener(() => {
    closed = true;
    if (stream) stream.abort(); // the player was closed: stop paying for tokens
  });

  const job = (await chrome.storage.session.get("job:" + msg.id))["job:" + msg.id];
  if (!job) return send({ type: "error", code: "gone" });
  if (job.error) return send({ type: "error", ...job.error });

  const [{ ptpKey }, { ptpSettings }] = await Promise.all([chrome.storage.local.get("ptpKey"), chrome.storage.sync.get("ptpSettings")]);
  const settings = PodcastCore.settings(ptpSettings);
  const key = PodcastCore.cacheKey(job.article.url, settings);
  if (!msg.force) {
    const hit = await saved(key);
    if (hit) return send({ type: "cached", ...hit });
  }
  if (!ptpKey) return send({ type: "error", code: "no-key" });

  send({ type: "start", model: settings.model, language: settings.language, minutes: PTP_LENGTHS[settings.length].minutes });
  let text = "";
  try {
    stream = client(ptpKey).beta.messages.stream(PodcastCore.request(settings, job.article));
    stream.on("text", (delta) => {
      text += delta;
      send({ type: "text", text: delta });
    });
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") {
      return send({ type: "error", code: "refusal", category: message.stop_details && message.stop_details.category });
    }
    const episode = PodcastCore.parseScript(text, true, settings.language);
    if (!episode.lines.length) return send({ type: "error", code: "bad-script" });
    const done = {
      model: message.model,
      stop: message.stop_reason,
      usage: message.usage,
      cost: PodcastCore.cost(message.usage, message.model),
      language: settings.language,
      text
    };
    // Only a finished episode is saved; one cut off at the limit isn't.
    if (message.stop_reason === "end_turn") await remember(key, { ...done, title: episode.title, url: job.article.url });
    send({ type: "done", ...done });
  } catch (err) {
    if (closed || err instanceof Anthropic.APIUserAbortError) return;
    send({ type: "error", ...explain(err) });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "podcast") return;
  port.onMessage.addListener((msg) => {
    if (msg && msg.type === "make" && msg.id) writeEpisode(port, msg);
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === "ptp-check-key") {
    // Looking up a model costs nothing, and a wrong key fails it.
    (async () => {
      try {
        await client(msg.key).models.retrieve(PTP_DEFAULTS.model);
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, ...explain(err) });
      }
    })();
    return true;
  }
});

chrome.action.onClicked.addListener((tab) => capture(tab));
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID) capture(tab);
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ID, title: "🎙 Turn this into a podcast", contexts: ["page", "selection"] });
  });
  if (reason === "install") chrome.runtime.openOptionsPage();
});
