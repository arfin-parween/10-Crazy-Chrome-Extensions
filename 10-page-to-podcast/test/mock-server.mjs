// One local server that plays every side for the tests:
//   Article sites:  /article/:name (fixture pages, with a driver that runs
//                   the real extract.js in them)
//   The player:     /__player?...#job (the real player.html, with the real
//                   background, SDK and a fake speech engine in the same page)
//   Settings:       /__options (the real options.html, same idea)
//   Anthropic:      POST /v1/messages (streamed like the real API) and
//                   GET /v1/models/:id
// The API key picks the scenario, so a test is just "use key sk-ant-test-rate".
// No real API calls, no cost.
import http from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ARTICLE } from "./fixtures/article.mjs";

const SCENARIO_KEYS = ["ok", "html", "bad", "rate", "busy", "refuse", "slow", "long", "junk"];
const escape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function startMock(root) {
  const fixture = (f) => readFileSync(join(root, "test/fixtures", f), "utf8");
  const log = { messages: [], models: [], aborted: 0 };

  // An extension page with its scripts swapped for the test set: the fake
  // chrome.*, a stub that sets the scene, the real background, the page's own
  // scripts and a driver that plays a scenario.
  function extensionPage(res, file, original, scripts) {
    let html = readFileSync(join(root, file), "utf8").replace(/\r/g, "");
    if (!html.includes(original)) throw new Error(`${file} scripts changed; update the mock`);
    const tags = scripts.map((s) => `<script src="${s}"></script>`).join("\n  ");
    html = html.replace("<head>", '<head>\n<base href="/__ext/">').replace(original, tags);
    return send(res, 200, html, "text/html");
  }
  const BACKGROUND = ["test/fake-chrome.js", "vendor/anthropic.js", "podcast-core.js"];

  function article(res, name) {
    let html;
    try {
      html = fixture(`pages/${name}.html`);
    } catch (_) {
      return send(res, 404, "no such article", "text/plain");
    }
    html = html
      .replace("{{PARAGRAPHS}}", ARTICLE.paragraphs.map((p, i) => (i === 3 ? `<h2>Who stayed</h2>\n    ` : "") + `<p>${escape(p)}</p>`).join("\n    "))
      .replace("{{SCRIPTS}}", '<script src="/__ext/test/extract-driver.js"></script>');
    send(res, 200, html, "text/html");
  }

  function send(res, status, body, type = "application/json", headers = {}) {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", "access-control-allow-origin": "*", ...headers });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  const apiError = (res, status, type, message, headers) =>
    send(res, status, { type: "error", error: { type, message }, request_id: "req_test" }, "application/json", { "request-id": "req_test", ...headers });

  // ---------- Anthropic ----------
  // SDK 1.20 sends an API key as "Authorization: Bearer"; older ones used x-api-key.
  const keyIn = (req) => req.headers["x-api-key"] || (req.headers.authorization || "").replace(/^Bearer /, "");
  function keyOf(req) {
    const m = /^sk-ant-test-(\w+)$/.exec(keyIn(req));
    return m && SCENARIO_KEYS.includes(m[1]) ? m[1] : "bad";
  }
  const tokens = (s) => Math.ceil(String(s).length / 4);

  // The same events, in the same order, as the real streaming API: a
  // thinking block first (empty text, like the API's default), then the text.
  async function stream(req, res, body, scenario) {
    let closed = false;
    res.on("close", () => {
      if (!res.writableEnded) {
        closed = true;
        log.aborted++;
      }
    });
    const usage = { input_tokens: tokens(body.system) + tokens(body.messages[0].content), cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_test" });
    const ev = (type, data) => !closed && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let text = fixture(/Write in English/.test(body.system) ? "episode-en.txt" : "episode.txt");
    if (scenario === "html") text = `TITLE: <b>Bold</b> title\nA: This shows <img src=x onerror="window.__pwned=1"> as text.\nB: And <script>window.__pwned=1</script> too.\n`;
    if (scenario === "junk") text = "Sure! Here's a summary of the article:\n\n- It is about a bakery.\n- It went well.\n";
    if (scenario === "refuse") text = "TITLE: x\n";
    ev("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { ...usage, output_tokens: 1 } } });
    ev("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
    ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "sig_test" } });
    ev("content_block_stop", { index: 0 });
    ev("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
    const chunks = text.match(/[\s\S]{1,40}/g) || [];
    for (let i = 0; i < chunks.length; i++) {
      ev("content_block_delta", { index: 1, delta: { type: "text_delta", text: chunks[i] } });
      await wait(scenario === "slow" && i === 0 ? 30000 : 12);
      if (closed) return;
    }
    ev("content_block_stop", { index: 1 });
    const stop = scenario === "refuse" ? "refusal" : scenario === "long" ? "max_tokens" : "end_turn";
    const stopDetails = scenario === "refuse" ? { type: "refusal", category: "bio", explanation: "test refusal" } : null;
    ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: 1200 } });
    ev("message_stop", {});
    res.end();
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    try {
      if (p.startsWith("/__ext/")) {
        const file = join(root, decodeURIComponent(p.slice(7)));
        const type = /\.m?js$/.test(file) ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".png") ? "image/png" : file.endsWith(".txt") ? "text/plain; charset=utf-8" : "text/html";
        return send(res, 200, readFileSync(file, type === "image/png" ? null : "utf8"), type);
      }
      if (p === "/__log") return send(res, 200, log);
      if (p === "/__tick") return setTimeout(() => send(res, 200, "tick", "text/plain"), 10);
      if (p === "/__player") {
        return extensionPage(res, "player.html", '<script src="podcast-core.js"></script>\n  <script src="player.js"></script>', [...BACKGROUND, "test/player-stub.js", "background.js", "player.js", "test/player-driver.js"]);
      }
      if (p === "/__options") {
        return extensionPage(res, "options.html", '<script src="podcast-core.js"></script>\n  <script src="options.js"></script>', [...BACKGROUND, "test/options-stub.js", "background.js", "options.js", "test/options-driver.js"]);
      }
      const art = /^\/article\/([\w-]+)$/.exec(p);
      if (art) return article(res, art[1]);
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
      if (model) {
        log.models.push({ key: keyIn(req), id: model[1] });
        if (keyOf(req) === "bad") return apiError(res, 401, "authentication_error", "invalid x-api-key");
        return send(res, 200, { type: "model", id: model[1], display_name: model[1], created_at: "2026-11-01T00:00:00Z" });
      }
      send(res, 404, "not found", "text/plain");
    } catch (e) {
      send(res, 500, String(e.stack || e), "text/plain");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    log,
    reset() {
      log.messages = [];
      log.models = [];
      log.aborted = 0;
    },
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); })
  };
}
