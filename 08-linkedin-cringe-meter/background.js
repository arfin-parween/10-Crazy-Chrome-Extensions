// LinkedIn Cringe Meter background. The only part that sees the API key.
//   tab ── "lcm-score" {text} ──► cache? ──► Claude ──► checked result
//   right-click on selected text ──► "lcm-selection" back to that tab
importScripts("vendor/anthropic.js", "cringe-core.js");
const { Anthropic } = AnthropicSDK;

// Tests point this at a local server. In the extension it's unset.
const API_BASE = self.__LCM_API_BASE__;
const MENU_ID = "lcm-check";

function client(apiKey) {
  // The key lives in this browser only and goes only to api.anthropic.com.
  // The SDK refuses to run in a browser-like place unless told it's on purpose.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, ...(API_BASE ? { baseURL: API_BASE } : {}) });
}

// Turn any failure into a short code the page knows how to explain.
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

// ---------- the cache: one result per text, model and language ----------
// Writes go one after another, so two posts scored at once can't overwrite
// each other's entry.
let cacheWrites = Promise.resolve();
async function cached(id) {
  const { lcmCache } = await chrome.storage.local.get("lcmCache");
  return (lcmCache && lcmCache[id]) || null;
}
function remember(id, entry) {
  cacheWrites = cacheWrites.then(async () => {
    const { lcmCache = {} } = await chrome.storage.local.get("lcmCache");
    lcmCache[id] = { ...entry, at: Date.now() };
    const ids = Object.keys(lcmCache).sort((a, b) => lcmCache[a].at - lcmCache[b].at);
    for (const old of ids.slice(0, Math.max(0, ids.length - LCM_CACHE_SIZE))) delete lcmCache[old];
    await chrome.storage.local.set({ lcmCache });
  });
  return cacheWrites;
}

async function score(msg) {
  const [{ lcmKey }, { lcmSettings }] = await Promise.all([chrome.storage.local.get("lcmKey"), chrome.storage.sync.get("lcmSettings")]);
  const settings = CringeCore.settings(lcmSettings);
  const text = CringeCore.clean(msg.text);
  const check = CringeCore.check(text);
  if (!check.ok) return { ok: false, code: check.reason };

  const id = CringeCore.hash(settings.model, settings.language, text);
  const hit = await cached(id);
  if (hit) return { ok: true, result: hit.result, model: hit.model, cost: hit.cost, cached: true };
  if (!lcmKey) return { ok: false, code: "no-key" };

  let message;
  try {
    message = await client(lcmKey).beta.messages.stream(CringeCore.request(settings, text)).finalMessage();
  } catch (err) {
    return { ok: false, ...explain(err) };
  }
  const base = { model: message.model, usage: message.usage, cost: CringeCore.cost(message.usage, message.model) };
  if (message.stop_reason === "refusal") {
    return { ok: false, code: "refusal", category: message.stop_details && message.stop_details.category, ...base };
  }
  if (message.stop_reason === "max_tokens") return { ok: false, code: "cut-off", ...base };
  let data;
  try {
    data = JSON.parse(message.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
  } catch (_) {
    return { ok: false, code: "bad-json", ...base };
  }
  const result = CringeCore.validResult(data, text);
  if (!result) return { ok: false, code: "bad-json", ...base };
  await remember(id, { result, model: base.model, cost: base.cost });
  return { ok: true, result, ...base, cached: false };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === "lcm-score") {
    score(msg).then(reply, (err) => reply({ ok: false, code: "unknown", detail: String(err) }));
    return true; // the reply comes later
  }
  if (msg.type === "lcm-open-options") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg.type === "lcm-check-key") {
    // Looking up a model costs nothing, and a wrong key fails it.
    (async () => {
      try {
        await client(msg.key).models.retrieve(LCM_DEFAULTS.model);
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, ...explain(err) });
      }
    })();
    return true;
  }
});

// Right-click on selected text: for posts the meter didn't find, comments,
// or anything else on LinkedIn.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab || tab.id == null) return;
  chrome.tabs.sendMessage(tab.id, { type: "lcm-selection", text: info.selectionText || "" }).catch(() => {});
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "📈 Check the cringe",
      contexts: ["selection"],
      documentUrlPatterns: ["https://www.linkedin.com/*"]
    });
  });
  if (reason === "install") chrome.runtime.openOptionsPage();
  // Put the meter into LinkedIn tabs that were already open.
  const tabs = await chrome.tabs.query({ url: "https://www.linkedin.com/*" });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["cringe-core.js", "content.js"] }).catch(() => {});
  }
});
