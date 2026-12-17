// One local server that plays both sides for the tests:
//   LinkedIn:  a demo feed page built like LinkedIn's (with the extension's
//              scripts injected)
//   Anthropic: POST /v1/messages (streamed, like the real API) and GET /v1/models/:id
// The API key picks the scenario, so a test is just "use key sk-ant-test-rate".
// No real API calls, no cost.
import http from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const SCENARIO_KEYS = ["ok", "bad", "rate", "busy", "refuse", "slow", "long", "junk", "fakequote", "html"];

// The mock's "judgment": fixed rules, so every test knows the answer.
const TROPES = [
  { name: "Humblebrag", re: /(humbled and honored to announce|thrilled to announce)/i, why: "Good news, wrapped in modesty nobody asked for." },
  { name: "Rejection-to-success arc", re: /rejected by \d+ companies/i, why: "The underdog origin story, required by law." },
  { name: "Here's what nobody tells you", re: /Here's what nobody tells you/, why: "Everybody tells you." },
  { name: "Stranger parable", re: /my Uber driver taught me/i, why: "Every driver on LinkedIn is a business guru." },
  { name: "Unpopular opinion", re: /Unpopular opinion/, why: "It's a popular opinion." },
  { name: "Engagement bait", re: /(Agree\? 👇|Agree\?|Thoughts\?|Comment [A-Z]+ and)/, why: "Asking the algorithm for a favour." },
  { name: "Hashtag pile", re: /(#\w+ ?){4,}/, why: "Five hashtags, zero information." }
];

export async function startMock(root) {
  const require = createRequire(import.meta.url);
  const posts = require(join(root, "test/fixtures/posts.js"));
  const log = { messages: [], models: [], active: 0, maxActive: 0 };
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const lines = (s) => esc(s).replace(/\n/g, "<br>");

  // A post in LinkedIn's markup, as of late 2026.
  function postHtml(p) {
    const actor = (name, headline) =>
      `<div class="update-components-actor"><div class="avatar"></div><div><span class="update-components-actor__title"><span aria-hidden="true">${esc(name)}</span><span class="visually-hidden">${esc(name)}</span></span>${headline ? `<span class="update-components-actor__description">${esc(headline)}</span>` : ""}</div></div>`;
    const commentary = (text) =>
      `<div class="update-components-text update-components-update-v2__commentary"><span dir="ltr"><span class="visually-hidden">Post text: </span>${lines(text)}</span></div>`;
    const body = p.text
      ? `<div class="feed-shared-update-v2__description-wrapper"><div class="feed-shared-inline-show-more-text">${commentary(p.text)}<button class="feed-shared-inline-show-more-text__see-more-less-toggle">…see more</button></div></div>`
      : `<div class="photo" role="img" aria-label="A photo"></div>`;
    const quoted = p.quoted ? `<div class="feed-shared-update-v2__update-content-wrapper">${actor(p.quoted.author)}${commentary(p.quoted.text)}</div>` : "";
    const comment = p.comment
      ? `<div class="comments-comments-list"><article class="comments-comment-entity"><div class="comments-comment-entity__content"><div class="update-components-text"><span dir="ltr">${lines(p.comment)}</span></div></div></article></div>`
      : "";
    return `<div class="feed-shared-update-v2" role="article" data-urn="urn:li:activity:${p.id}">${actor(p.author, p.headline)}${body}${quoted}<div class="social">👍 Like &nbsp; 💬 Comment &nbsp; 🔁 Repost</div>${comment}</div>`;
  }

  function feedPage(res, url) {
    const strict = url.searchParams.get("strict") === "1";
    const scripts = ["test/fake-chrome.js", "test/page-stub.js", "vendor/anthropic.js", "cringe-core.js", "background.js", "content.js", "test/driver.js"];
    const html = readFileSync(join(root, "test/fixtures/feed-page.html"), "utf8")
      .replace("{{CSP}}", strict ? `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'">` : "")
      .replace("{{POSTS}}", posts.feed.map(postHtml).join("\n") + `\n<div class="new-layout" id="unknown">${esc(posts.unknown)}</div>`)
      .replace("{{MORE}}", posts.more.map(postHtml).join("\n"))
      .replace("{{SCRIPTS}}", scripts.map((s) => `<script src="/__ext/${s}"></script>`).join("\n"));
    send(res, 200, html, "text/html");
  }

  function optionsPage(res) {
    // The real options page, with the real background in the same page.
    const original = '<script src="cringe-core.js"></script>\n  <script src="options.js"></script>';
    let html = readFileSync(join(root, "options.html"), "utf8").replace(/\r/g, "");
    if (!html.includes(original)) throw new Error("options.html scripts changed; update the mock");
    const scripts = ["test/fake-chrome.js", "test/page-stub.js", "vendor/anthropic.js", "cringe-core.js", "background.js", "options.js", "test/options-driver.js"];
    html = html.replace("<head>", '<head>\n<base href="/__ext/">').replace(original, scripts.map((s) => `<script src="${s}"></script>`).join("\n"));
    send(res, 200, html, "text/html");
  }

  function send(res, status, body, type = "application/json", headers = {}) {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...headers });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  const apiError = (res, status, type, message, headers) =>
    send(res, status, { type: "error", error: { type, message }, request_id: "req_test" }, "application/json", { "request-id": "req_test", ...headers });

  // SDK 1.20 sends an API key as "Authorization: Bearer"; older ones used x-api-key.
  const keyIn = (req) => req.headers["x-api-key"] || (req.headers.authorization || "").replace(/^Bearer /, "");
  function keyOf(req) {
    const m = /^sk-ant-test-(\w+)$/.exec(keyIn(req));
    return m && SCENARIO_KEYS.includes(m[1]) ? m[1] : "bad";
  }

  function judge(body, scenario) {
    const text = (/<post>\n([\s\S]*)\n<\/post>/.exec(body.messages[0].content) || [])[1] || "";
    if (/laid off/i.test(text)) {
      return { score: 40, verdict: "Someone's going through it. Be kind, share the post.", sensitive: true, tropes: [], translation: "I need a job." };
    }
    const tropes = [];
    for (const t of TROPES) {
      const m = t.re.exec(text);
      if (m) tropes.push({ name: t.name, quote: m[0].trim(), why: t.why });
    }
    const short = text.split("\n").filter((l) => l.trim() && l.trim().split(/\s+/).length <= 3);
    if (short.length >= 2) tropes.splice(1, 0, { name: "Broetry", quote: short[0].trim(), why: "One thought per paragraph, for drama." });
    if (scenario === "fakequote") tropes.push({ name: "Made-up quote", quote: "I wake up at 4 AM every day", why: "Not in the post at all." });
    const n = tropes.length;
    const score = Math.min(100, 8 + 17 * n);
    let verdict = n >= 4 ? "This post has more line breaks than accomplishments." : n >= 2 ? "A sales pitch in a wisdom costume." : n === 1 ? "Mostly fine, one stock phrase." : "A normal post. LinkedIn would like a word.";
    if (scenario === "html") verdict = 'Nice <img src=x onerror="window.__pwned=1"> post';
    const translation = /new role/.test(text) ? "I got a new job." : /playbook/.test(text) ? "Buy my playbook." : /build cache/.test(text) ? "Our builds got faster." : "I posted something.";
    return { score, verdict, sensitive: false, tropes, translation };
  }

  // The same events, in the same order, as the real streaming API: a thinking
  // block first (empty text, like the API's default), then the JSON as text.
  async function stream(req, res, body, scenario) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let closed = false;
    res.on("close", () => (closed = !res.writableEnded));
    log.active++;
    log.maxActive = Math.max(log.maxActive, log.active);
    try {
      await wait(scenario === "slow" ? 1500 : 150);
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_test" });
      const ev = (type, data) => !closed && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      let text = scenario === "junk" ? "Honestly? 7/10. Very LinkedIn." : JSON.stringify(judge(body, scenario));
      if (scenario === "refuse") text = "";
      if (scenario === "long") text = text.slice(0, 30);
      ev("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { input_tokens: 900, output_tokens: 1 } } });
      ev("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
      ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "sig_test" } });
      ev("content_block_stop", { index: 0 });
      ev("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
      for (const chunk of text.match(/[\s\S]{1,60}/g) || []) {
        ev("content_block_delta", { index: 1, delta: { type: "text_delta", text: chunk } });
        await wait(5);
      }
      ev("content_block_stop", { index: 1 });
      const stop = scenario === "refuse" ? "refusal" : scenario === "long" ? "max_tokens" : "end_turn";
      const stopDetails = scenario === "refuse" ? { type: "refusal", category: "general_harms", explanation: "test refusal" } : null;
      ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: 260 } });
      ev("message_stop", {});
      res.end();
    } finally {
      log.active--;
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    try {
      if (p.startsWith("/__ext/")) {
        const file = join(root, p.slice(7));
        const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".png") ? "image/png" : "text/html";
        return send(res, 200, readFileSync(file, type === "image/png" ? null : "utf8"), type);
      }
      if (p === "/__log") return send(res, 200, log);
      if (p === "/__tick") return setTimeout(() => send(res, 200, "tick", "text/plain"), 10);
      if (p === "/__options") return optionsPage(res);
      if (p === "/feed/") return feedPage(res, url);
      if (p === "/v1/messages" && req.method === "POST") {
        let data = "";
        for await (const c of req) data += c;
        const body = JSON.parse(data);
        const scenario = keyOf(req);
        log.messages.push({ headers: req.headers, body, scenario });
        if (scenario === "bad") return apiError(res, 401, "authentication_error", "invalid x-api-key");
        if (scenario === "rate") return apiError(res, 429, "rate_limit_error", "Number of requests has exceeded your rate limit", { "retry-after-ms": "1" });
        if (scenario === "busy") return apiError(res, 529, "overloaded_error", "Overloaded", { "retry-after-ms": "1" });
        return stream(req, res, body, scenario);
      }
      const model = /^\/v1\/models\/([\w.-]+)$/.exec(p);
      if (model && req.method === "GET") {
        log.models.push({ key: keyIn(req), id: model[1] });
        if (keyOf(req) === "bad") return apiError(res, 401, "authentication_error", "invalid x-api-key");
        return send(res, 200, { type: "model", id: model[1], display_name: model[1], created_at: "2026-01-01T00:00:00Z" });
      }
      send(res, 404, "not found", "text/plain");
    } catch (e) {
      send(res, 500, String(e.stack || e), "text/plain");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const reset = () => {
    log.messages = [];
    log.models = [];
    log.maxActive = 0;
  };
  return { url: `http://127.0.0.1:${server.address().port}`, log, reset, close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}
