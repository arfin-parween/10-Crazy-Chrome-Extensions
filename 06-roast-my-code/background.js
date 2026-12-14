// Roast My Code background. The only part that sees the API key.
//   tab ──port "roast"──► download the code from GitHub ──► Claude (streaming)
//        ◄── "source", "text", "text", ..., "done" or "error" ──┘
importScripts("vendor/anthropic.js", "roast-core.js");
const { Anthropic } = AnthropicSDK;

// Tests point these at a local server. In the extension they're unset.
const GITHUB = self.__RMC_GITHUB__ || "https://github.com";
const API_BASE = self.__RMC_API_BASE__;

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

async function download(page) {
  let res;
  try {
    // With the user's GitHub cookies, so private repos they can see work too.
    res = await fetch(GITHUB + page.source, { credentials: "include" });
  } catch (_) {
    return { error: { code: "github-offline" } };
  }
  if (!res.ok) return { error: { code: "github", status: res.status } };
  const text = await res.text();
  const check = RoastCore.checkCode(text);
  if (!check.ok) return { error: { code: check.reason, chars: check.chars } };
  return { text, check };
}

async function roast(port, page) {
  let closed = false;
  let stream = null;
  const send = (msg) => {
    if (!closed) port.postMessage(msg);
  };
  port.onDisconnect.addListener(() => {
    closed = true;
    if (stream) stream.abort(); // the panel was closed: stop paying for tokens
  });

  const [{ rmcKey }, { rmcSettings }] = await Promise.all([
    chrome.storage.local.get("rmcKey"),
    chrome.storage.sync.get("rmcSettings")
  ]);
  if (!rmcKey) return send({ type: "error", code: "no-key" });
  const settings = RoastCore.settings(rmcSettings);

  const got = await download(page);
  if (got.error) return send({ type: "error", ...got.error });
  if (closed) return;
  send({ type: "source", lines: got.check.lines, chars: got.check.chars, model: settings.model, heat: settings.heat });

  try {
    stream = client(rmcKey).beta.messages.stream(RoastCore.request(settings, page, got.text));
    stream.on("text", (delta) => send({ type: "text", text: delta }));
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") {
      return send({ type: "error", code: "refusal", category: message.stop_details && message.stop_details.category });
    }
    send({
      type: "done",
      model: message.model,
      stop: message.stop_reason,
      usage: message.usage,
      cost: RoastCore.cost(message.usage, message.model)
    });
  } catch (err) {
    if (closed || err instanceof Anthropic.APIUserAbortError) return;
    send({ type: "error", ...explain(err) });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "roast") return;
  port.onMessage.addListener((msg) => {
    if (msg && msg.type === "roast" && msg.page) roast(port, msg.page);
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === "rmc-open-options") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg.type === "rmc-check-key") {
    // Looking up a model costs nothing, and a wrong key fails it.
    (async () => {
      try {
        await client(msg.key).models.retrieve(RMC_DEFAULTS.model);
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, ...explain(err) });
      }
    })();
    return true;
  }
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") chrome.runtime.openOptionsPage();
  // Put the button into GitHub tabs that were already open.
  const tabs = await chrome.tabs.query({ url: "https://github.com/*" });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["roast-core.js", "content.js"] }).catch(() => {});
  }
});
