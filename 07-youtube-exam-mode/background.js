// YouTube Exam Mode background. The only part that sees the API key.
//   tab ── "yem-quiz" {video, from, to, lines} ──► Claude ──► checked questions
importScripts("vendor/anthropic.js", "exam-core.js");
const { Anthropic } = AnthropicSDK;

// Tests point this at a local server. In the extension it's unset.
const API_BASE = self.__YEM_API_BASE__;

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

async function quiz(msg) {
  const [{ yemKey }, { yemSettings }] = await Promise.all([chrome.storage.local.get("yemKey"), chrome.storage.sync.get("yemSettings")]);
  if (!yemKey) return { ok: false, code: "no-key" };
  const settings = ExamCore.settings(yemSettings);
  const lines = (msg.lines || []).filter((l) => l && Number.isFinite(l.s) && typeof l.t === "string");
  if (!lines.length) return { ok: false, code: "no-lines" };

  let message;
  try {
    const stream = client(yemKey).beta.messages.stream(ExamCore.request(settings, msg.video || {}, msg.from, msg.to, lines));
    message = await stream.finalMessage();
  } catch (err) {
    return { ok: false, ...explain(err) };
  }
  const base = { model: message.model, usage: message.usage, cost: ExamCore.cost(message.usage, message.model) };
  if (message.stop_reason === "refusal") {
    return { ok: false, code: "refusal", category: message.stop_details && message.stop_details.category, ...base };
  }
  if (message.stop_reason === "max_tokens") return { ok: false, code: "cut-off", ...base };
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    return { ok: false, code: "bad-json", ...base };
  }
  const questions = ExamCore.validQuestions(data, msg.from, msg.to, settings.count);
  const empty = Array.isArray(data.questions) && data.questions.length === 0;
  if (!questions.length && !empty) return { ok: false, code: "bad-json", ...base };
  return { ok: true, questions, ...base };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === "yem-quiz") {
    quiz(msg).then(reply, (err) => reply({ ok: false, code: "unknown", detail: String(err) }));
    return true; // the reply comes later
  }
  if (msg.type === "yem-open-options") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg.type === "yem-check-key") {
    // Looking up a model costs nothing, and a wrong key fails it.
    (async () => {
      try {
        await client(msg.key).models.retrieve(YEM_DEFAULTS.model);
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
  // Put the button into YouTube tabs that were already open.
  const tabs = await chrome.tabs.query({ url: "https://www.youtube.com/*" });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["exam-core.js", "transcript.js", "content.js"] }).catch(() => {});
  }
});
