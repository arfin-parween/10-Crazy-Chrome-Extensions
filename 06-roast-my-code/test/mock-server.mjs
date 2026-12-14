// One local server that plays both sides for the tests:
//   GitHub:    repo pages (with the extension's scripts injected), raw files, PR diffs
//   Anthropic: POST /v1/messages (streamed, like the real API) and GET /v1/models/:id
// The API key picks the scenario, so a test is just "use key sk-ant-test-rate".
// No real API calls, no cost.
import http from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCENARIO_KEYS = ["ok", "html", "bad", "rate", "busy", "refuse", "slow", "long", "pr"];

export async function startMock(root) {
  const fixture = (f) => readFileSync(join(root, "test/fixtures", f), "utf8");
  const log = { messages: [], models: [], aborted: 0, raw: [] };

  const raw = {
    "/demo/todo-api/raw/main/src/server.js": () => fixture("server.js"),
    "/demo/todo-api/raw/main/huge.js": () => "// big\n" + "x".repeat(250000),
    "/demo/todo-api/raw/main/logo.png": () => "\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR",
    "/demo/todo-api/raw/main/empty.txt": () => "",
    "/demo/todo-api/pull/7.diff": () => fixture("pr-7.diff")
  };

  function page(req, res, url) {
    const strict = url.searchParams.get("strict") === "1";
    const options = url.pathname === "/__options";
    const scripts = ["test/fake-chrome.js", "test/page-stub.js", "vendor/anthropic.js", "roast-core.js", "background.js"];
    if (options) {
      // The real options page, with the real background in the same page.
      const original = '<script src="roast-core.js"></script>\n  <script src="options.js"></script>';
      let html = readFileSync(join(root, "options.html"), "utf8").replace(/\r/g, "");
      if (!html.includes(original)) throw new Error("options.html scripts changed; update the mock");
      const tags = scripts.concat("options.js", "test/options-driver.js").map((s) => `<script src="${s}"></script>`).join("\n");
      html = html.replace("<head>", '<head>\n<base href="/__ext/">').replace(original, tags);
      return send(res, 200, html, "text/html");
    }
    const parts = url.pathname.split("/").filter(Boolean);
    const repo = parts.slice(0, 2).join("/");
    const isPr = parts[2] === "pull";
    const rest = parts.slice(3).join("/");
    const rawPath = isPr ? `/${repo}/pull/${parts[3]}.diff` : parts[2] === "blob" ? `/${repo}/raw/${rest}` : "";
    const tags = scripts.concat("content.js", "test/driver.js").map((s) => `<script src="/__ext/${s}"></script>`).join("\n");
    const html = fixture("repo-page.html")
      .replace("{{TITLE}}", `${repo}${rest ? " · " + rest : ""}`)
      .replace("{{CSP}}", strict ? `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'">` : "")
      .replace("{{REPO}}", repo)
      .replace("{{PATH}}", isPr ? `Pull request #${parts[3]}` : rest.split("/").slice(1).join(" / ") || "README")
      .replace("{{BAR}}", isPr ? "Files changed" : `${(raw[rawPath] ? raw[rawPath]() : "").replace(/\n$/, "").split("\n").length} lines`)
      .replace("{{RAW}}", JSON.stringify(rawPath || "/nothing"))
      .replace("{{SCRIPTS}}", tags);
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
    const key = keyIn(req);
    const m = /^sk-ant-test-(\w+)$/.exec(key);
    return m && SCENARIO_KEYS.includes(m[1]) ? m[1] : "bad";
  }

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
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_test" });
    const ev = (type, data) => !closed && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let text = fixture("review.md");
    if (scenario === "html") text = `## 🔥 The roast\nThis renders <img src=x onerror="window.__pwned=1"> and <b>tags</b> as text.\n\nScore: 9/10\n`;
    if (scenario === "refuse") text = "I'll start";
    const model = body.model;
    ev("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { input_tokens: 1234, output_tokens: 1 } } });
    ev("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
    ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "sig_test" } });
    ev("content_block_stop", { index: 0 });
    ev("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
    const chunks = text.match(/[\s\S]{1,40}/g) || [];
    for (let i = 0; i < chunks.length; i++) {
      ev("content_block_delta", { index: 1, delta: { type: "text_delta", text: chunks[i] } });
      await wait(scenario === "slow" && i === 0 ? 30000 : 15);
      if (closed) return;
    }
    ev("content_block_stop", { index: 1 });
    const stop = scenario === "refuse" ? "refusal" : scenario === "long" ? "max_tokens" : "end_turn";
    const stopDetails = scenario === "refuse" ? { type: "refusal", category: "cyber", explanation: "test refusal" } : null;
    ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: 567 } });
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
      if (raw[p]) {
        log.raw.push(p);
        return send(res, 200, raw[p](), "text/plain; charset=utf-8");
      }
      if (/\/raw\/|\.diff$/.test(p)) {
        log.raw.push(p);
        return send(res, 404, "Not Found", "text/plain");
      }
      if (p === "/__options" || /^\/[\w.-]+\/[\w.-]+(\/.*)?$/.test(p)) return page(req, res, url);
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
      log.raw = [];
      log.aborted = 0;
    },
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); })
  };
}
