// One local server that plays every side for the tests:
//   GitHub pages:  /owner/repo (with the extension's scripts injected)
//   GitHub API:    /ghapi/repos/:o/:r and /ghapi/repos/:o/:r/git/trees/:branch
//   Raw files:     /raw/:o/:r/:branch/:path
//   Anthropic:     POST /v1/messages (streamed like the real API, with a
//                  pretend prompt cache) and GET /v1/models/:id
// The API key picks the scenario, so a test is just "use key sk-ant-test-rate".
// No real API calls, no cost.
import http from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPOS } from "./fixtures/repos.mjs";

const SCENARIO_KEYS = ["ok", "html", "bad", "rate", "busy", "refuse", "slow", "long"];
const escape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The tree GitHub's API would send: every file, and every folder above them.
export function treeOf(files) {
  const entries = new Map();
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (!entries.has(dir)) entries.set(dir, { path: dir, mode: "040000", type: "tree", sha: "t" + i });
    }
    entries.set(path, { path, mode: "100644", type: "blob", sha: "b", size: Buffer.byteLength(text) });
  }
  return [...entries.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
}

export async function startMock(root) {
  const fixture = (f) => readFileSync(join(root, "test/fixtures", f), "utf8");
  const log = { messages: [], models: [], aborted: 0, gh: [], raw: [] };
  const promptCache = new Set();

  function page(req, res, url) {
    const strict = url.searchParams.get("strict") === "1";
    const scripts = ["test/fake-chrome.js", "test/page-stub.js", "vendor/anthropic.js", "repo-core.js", "background.js"];
    if (url.pathname === "/__options") {
      // The real options page, with the real background in the same page.
      const original = '<script src="repo-core.js"></script>\n  <script src="options.js"></script>';
      let html = readFileSync(join(root, "options.html"), "utf8").replace(/\r/g, "");
      if (!html.includes(original)) throw new Error("options.html scripts changed; update the mock");
      const tags = scripts.concat("options.js", "test/options-driver.js").map((s) => `<script src="${s}"></script>`).join("\n");
      html = html.replace("<head>", '<head>\n<base href="/__ext/">').replace(original, tags);
      return send(res, 200, html, "text/html");
    }
    const parts = url.pathname.split("/").filter(Boolean);
    const name = parts.slice(0, 2).join("/");
    const repo = REPOS[name] || { files: {} };
    const folder = parts[2] === "tree" ? parts.slice(4).join("/") : "";
    const prefix = folder ? folder + "/" : "";
    const children = new Map();
    for (const path of Object.keys(repo.files)) {
      if (!path.startsWith(prefix)) continue;
      const [first, ...more] = path.slice(prefix.length).split("/");
      children.set(first, more.length > 0);
    }
    const rows = [...children]
      .sort((a, b) => Number(b[1]) - Number(a[1]) || (a[0] < b[0] ? -1 : 1))
      .map(([n, dir]) => `<div class="row"><span class="ic">${dir ? "📁" : "📄"}</span>${escape(n)}</div>`)
      .join("");
    const tags = scripts.concat("content.js", "test/driver.js").map((s) => `<script src="/__ext/${s}"></script>`).join("\n");
    const html = fixture("repo-page.html")
      .replace("{{TITLE}}", escape(`${name}${parts[2] ? " · " + parts.slice(2).join("/") : ""}`))
      .replace("{{CSP}}", strict ? `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'">` : "")
      .replace("{{REPO}}", escape(name.replace("/", " / ")))
      .replace("{{CRUMBS}}", escape(parts[2] === "issues" ? "Issues" : `${repo.branch || "main"}${folder ? " / " + folder : ""}`))
      .replace("{{HEAD}}", escape(`${Object.keys(repo.files).length} files`))
      .replace("{{ROWS}}", rows)
      .replace("{{README}}", escape(folder ? "" : repo.files["README.md"] || ""))
      .replace("{{SCRIPTS}}", tags);
    send(res, 200, html, "text/html");
  }

  function send(res, status, body, type = "application/json", headers = {}) {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", "access-control-allow-origin": "*", ...headers });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  const apiError = (res, status, type, message, headers) =>
    send(res, status, { type: "error", error: { type, message }, request_id: "req_test" }, "application/json", { "request-id": "req_test", ...headers });

  // ---------- GitHub's API and raw files ----------
  function github(res, p, search) {
    log.gh.push(p + search);
    const m = /^\/ghapi\/repos\/([^/]+)\/([^/]+)(?:\/git\/trees\/(.+))?$/.exec(p);
    const name = m && `${decodeURIComponent(m[1])}/${decodeURIComponent(m[2])}`;
    const repo = name && REPOS[name];
    if (repo && repo.limited) {
      return send(res, 403, { message: "API rate limit exceeded for 127.0.0.1." }, "application/json", {
        "x-ratelimit-limit": "60",
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": "1797540585"
      });
    }
    if (!repo) return send(res, 404, { message: "Not Found" });
    if (!m[3]) return send(res, 200, { full_name: name, default_branch: repo.branch, private: false, ...repo.info });
    if (decodeURIComponent(m[3]) !== repo.branch) return send(res, 404, { message: "Not Found" });
    if (repo.empty) return send(res, 409, { message: "Git Repository is empty." });
    return send(res, 200, { sha: "tree0123456789", truncated: !!repo.truncated, tree: treeOf(repo.files) });
  }

  function raw(res, p) {
    log.raw.push(p);
    for (const [name, repo] of Object.entries(REPOS)) {
      const start = `/raw/${name}/`;
      if (!p.startsWith(start)) continue;
      const rest = p.slice(start.length).split("/").map(decodeURIComponent).join("/");
      if (!rest.startsWith(repo.branch + "/")) break;
      const path = rest.slice(repo.branch.length + 1);
      if ((repo.failRaw || []).includes(path)) return send(res, 500, "oops", "text/plain");
      if (path in repo.files) return send(res, 200, repo.files[path], "text/plain; charset=utf-8");
    }
    return send(res, 404, "404: Not Found", "text/plain");
  }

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
  // Everything up to the block with cache_control is the cached prefix; the
  // mock remembers prefixes it has seen, like the real prompt cache.
  async function stream(req, res, body, scenario) {
    let closed = false;
    res.on("close", () => {
      if (!res.writableEnded) {
        closed = true;
        log.aborted++;
      }
    });
    const blocks = body.messages[0].content;
    const marked = blocks.findIndex((b) => b.cache_control);
    const prefix = JSON.stringify([body.model, body.system, blocks.slice(0, marked + 1).map((b) => b.text)]);
    const hit = marked >= 0 && promptCache.has(prefix);
    if (marked >= 0) promptCache.add(prefix);
    const cachedTokens = marked >= 0 ? tokens(body.system) + blocks.slice(0, marked + 1).reduce((n, b) => n + tokens(b.text), 0) : 0;
    const restTokens = blocks.slice(marked + 1).reduce((n, b) => n + tokens(b.text), 0);
    const usage = {
      input_tokens: marked >= 0 ? restTokens : restTokens + tokens(body.system),
      cache_creation_input_tokens: hit ? 0 : cachedTokens,
      cache_read_input_tokens: hit ? cachedTokens : 0
    };
    log.messages[log.messages.length - 1].cacheHit = hit;

    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_test" });
    const ev = (type, data) => !closed && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const asking = blocks[blocks.length - 1].text !== "Write the walkthrough.";
    let text = fixture(asking ? "answer.md" : "walkthrough.md");
    if (scenario === "html") text = `## 🗺 In one breath\nThis shows <img src=x onerror="window.__pwned=1"> and <b>tags</b> as text, and \`<script>alert(1)</script>\` too.\n`;
    if (scenario === "refuse") text = "Let me";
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
    const stopDetails = scenario === "refuse" ? { type: "refusal", category: "cyber", explanation: "test refusal" } : null;
    ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: 850 } });
    ev("message_stop", {});
    res.end();
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    try {
      if (p.startsWith("/__ext/")) {
        const file = join(root, p.slice(7));
        const type = file.endsWith(".js") || file.endsWith(".mjs") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".png") ? "image/png" : "text/html";
        return send(res, 200, readFileSync(file, type === "image/png" ? null : "utf8"), type);
      }
      if (p === "/__log") return send(res, 200, log);
      if (p === "/__tick") return setTimeout(() => send(res, 200, "tick", "text/plain"), 10);
      if (p.startsWith("/ghapi/")) return github(res, p, url.search);
      if (p.startsWith("/raw/")) return raw(res, p);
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
    reset({ cache = false } = {}) {
      log.messages = [];
      log.models = [];
      log.gh = [];
      log.raw = [];
      log.aborted = 0;
      if (cache) promptCache.clear();
    },
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); })
  };
}
