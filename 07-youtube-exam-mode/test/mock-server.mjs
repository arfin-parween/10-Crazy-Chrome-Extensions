// One local server that plays both sides for the tests:
//   YouTube:   watch pages (with the extension's scripts injected) and the
//              transcript panel's data
//   Anthropic: POST /v1/messages (streamed, like the real API) and GET /v1/models/:id
// The API key picks the scenario, so a test is just "use key sk-ant-test-rate".
// No real API calls, no cost.
import http from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const SCENARIO_KEYS = ["ok", "bad", "rate", "busy", "refuse", "slow", "long", "junk", "badq", "empty", "html"];
const VIDEOS = {
  gitbranch12: { title: "Git branches in 12 minutes", duration: 720 },
  musicintro12: { title: "Git branches (with a long intro)", duration: 720 },
  cssgrid06: { title: "CSS grid in 5 minutes", duration: 300 }
};

export async function startMock(root) {
  const require = createRequire(import.meta.url);
  const transcripts = require(join(root, "test/fixtures/transcripts.js"));
  const log = { messages: [], models: [], transcripts: [] };
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  function watchPage(res, url) {
    const id = url.searchParams.get("v");
    const v = VIDEOS[id] || { title: "Some video", duration: 600 };
    const strict = url.searchParams.get("strict") === "1";
    const scripts = ["test/fake-chrome.js", "test/page-stub.js", "vendor/anthropic.js", "exam-core.js", "background.js", "transcript.js", "content.js", "test/driver.js"];
    const html = readFileSync(join(root, "test/fixtures/watch-page.html"), "utf8")
      .replaceAll("{{TITLE}}", v.title)
      .replace("{{DURATION}}", String(v.duration))
      .replace("{{CSP}}", strict ? `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'">` : "")
      .replace("{{SCRIPTS}}", scripts.map((s) => `<script src="/__ext/${s}"></script>`).join("\n"));
    send(res, 200, html, "text/html");
  }

  function optionsPage(res) {
    // The real options page, with the real background in the same page.
    const original = '<script src="exam-core.js"></script>\n  <script src="options.js"></script>';
    let html = readFileSync(join(root, "options.html"), "utf8").replace(/\r/g, "");
    if (!html.includes(original)) throw new Error("options.html scripts changed; update the mock");
    const scripts = ["test/fake-chrome.js", "test/page-stub.js", "vendor/anthropic.js", "exam-core.js", "background.js", "options.js", "test/options-driver.js"];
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

  // The quiz the mock "writes": one question per picked transcript line, the
  // right answer first (the extension shuffles), `at` = that line's time.
  function quizFor(body, scenario) {
    const content = body.messages[0].content;
    const lines = [...content.matchAll(/^\[(\d+):(\d{2})\] (.*)$/gm)].map((m) => ({ s: Number(m[1]) * 60 + Number(m[2]), t: m[3] }));
    const count = Number((/Write (\d+) questions/.exec(content) || [])[1] || 3);
    if (scenario === "empty") return { questions: [] };
    const picks = [];
    for (let i = 0; i < count && lines.length; i++) picks.push(lines[Math.floor(((i + 0.5) * lines.length) / count)]);
    const questions = picks.map((l, i) => ({
      question: scenario === "html" ? `Which tag is <img src=x onerror="window.__pwned=1">?` : `What does the video say at ${clock(l.s)}?`,
      options: [`"${l.t}"`, `Wrong answer ${i + 1}a`, `Wrong answer ${i + 1}b`, `Wrong answer ${i + 1}c`],
      answer: scenario === "badq" ? 7 : 0,
      explanation: `At ${clock(l.s)} the speaker says: "${l.t}"`,
      at: l.s
    }));
    return { questions };
  }

  // The same events, in the same order, as the real streaming API: a thinking
  // block first (empty text, like the API's default), then the JSON as text.
  async function stream(req, res, body, scenario) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let closed = false;
    res.on("close", () => (closed = !res.writableEnded));
    if (scenario === "slow") await wait(1500);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_test" });
    const ev = (type, data) => !closed && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    let text = scenario === "junk" ? "Sure! Here are some questions: 1. What is git?" : JSON.stringify(quizFor(body, scenario));
    if (scenario === "refuse") text = "";
    if (scenario === "long") text = text.slice(0, 40);
    ev("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { input_tokens: 2100, output_tokens: 1 } } });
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
    const stopDetails = scenario === "refuse" ? { type: "refusal", category: "cyber", explanation: "test refusal" } : null;
    ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: 640 } });
    ev("message_stop", {});
    res.end();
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
      if (p.startsWith("/__transcript/")) {
        const id = p.slice(14);
        log.transcripts.push(id);
        return send(res, 200, transcripts[id] || []);
      }
      if (p === "/__options") return optionsPage(res);
      if (p === "/watch") return watchPage(res, url);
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
    log.transcripts = [];
  };
  return { url: `http://127.0.0.1:${server.address().port}`, log, reset, close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}
