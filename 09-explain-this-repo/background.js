// Explain This Repo background. The only part that sees the API key.
//   tab ──port "explain"──► saved walkthrough? ──► free
//                       └─► GitHub: repo, file tree, key files ──► Claude (streaming)
//        ◄── "stage", "source", "text", ..., "done" or "error" ──┘
//   tab ──port "explain" {ask}──► the same repo material + the question ──► Claude
importScripts("vendor/anthropic.js", "repo-core.js");
const { Anthropic } = AnthropicSDK;

// Tests point these at a local server. In the extension they're unset.
const GITHUB_API = self.__ETR_GITHUB_API__ || "https://api.github.com";
const RAW = self.__ETR_RAW__ || "https://raw.githubusercontent.com";
const API_BASE = self.__ETR_API_BASE__;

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

// ---------- GitHub ----------
class GitHubError extends Error {
  constructor(info) {
    super(info.code);
    this.info = info;
  }
}
const enc = (s) => s.split("/").map(encodeURIComponent).join("/");

async function gh(path) {
  let res;
  try {
    res = await fetch(GITHUB_API + path, { headers: { Accept: "application/vnd.github+json" } });
  } catch (_) {
    throw new GitHubError({ code: "github-offline" });
  }
  if (res.ok) return res.json();
  // Without a token GitHub allows 60 lookups an hour from one address.
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    throw new GitHubError({ code: "gh-limit", reset: Number(res.headers.get("x-ratelimit-reset")) || null });
  }
  if (res.status === 404) throw new GitHubError({ code: "gh-not-found" });
  if (res.status === 409) throw new GitHubError({ code: "gh-empty" });
  throw new GitHubError({ code: "github", status: res.status });
}

// Download a few files at a time. A file that fails is left out, not fatal.
async function download(repo, branch, picked, isClosed) {
  const out = new Array(picked.length).fill(null);
  let next = 0;
  async function worker() {
    while (next < picked.length && !isClosed()) {
      const i = next++;
      const p = picked[i];
      try {
        const res = await fetch(`${RAW}/${enc(repo.owner)}/${enc(repo.repo)}/${enc(branch)}/${enc(p.path)}`);
        if (!res.ok) continue;
        const text = await res.text();
        if (!text.trim() || text.includes("\u0000")) continue;
        out[i] = { path: p.path, ...RepoCore.cut(text, p.take) };
      } catch (_) {}
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return out.filter(Boolean);
}

// The repo material for one repo: two GitHub API calls and the key files.
// Kept in memory for follow-up questions (the last three repos).
const materials = new Map();
async function gather(repo, send, isClosed) {
  send({ type: "stage", stage: "repo" });
  const info = await gh(`/repos/${enc(repo.owner)}/${enc(repo.repo)}`);
  const branch = info.default_branch;
  if (isClosed()) return null;
  send({ type: "stage", stage: "tree", branch });
  const tree = await gh(`/repos/${enc(repo.owner)}/${enc(repo.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const entries = (tree.tree || []).filter((e) => e.type === "blob" || e.type === "tree");
  if (!entries.some((e) => e.type === "blob")) throw new GitHubError({ code: "gh-empty" });
  const picked = RepoCore.pickFiles(entries.filter((e) => e.type === "blob"));
  if (isClosed()) return null;
  send({ type: "stage", stage: "files", count: picked.length });
  const files = await download(repo, branch, picked, isClosed);
  if (isClosed()) return null;
  const listing = RepoCore.treeListing(entries);
  const meta = { description: info.description, language: info.language, stars: info.stargazers_count, topics: info.topics };
  const context = RepoCore.context({ ...repo, branch, meta, tree: listing, truncated: !!tree.truncated, files });
  const material = {
    branch,
    context,
    index: RepoCore.index(entries),
    files: files.map((f) => ({ path: f.path, cut: f.cut })),
    treeFiles: listing.files,
    truncated: !!tree.truncated
  };
  const id = `${repo.owner}/${repo.repo}`.toLowerCase();
  materials.delete(id);
  materials.set(id, material);
  while (materials.size > 3) materials.delete(materials.keys().next().value);
  return material;
}

// ---------- saved walkthroughs: one per repo, model, language and reader ----------
let cacheWrites = Promise.resolve();
async function saved(id) {
  const { etrCache } = await chrome.storage.local.get("etrCache");
  return (etrCache && etrCache[id]) || null;
}
function remember(id, entry) {
  cacheWrites = cacheWrites.then(async () => {
    const { etrCache = {} } = await chrome.storage.local.get("etrCache");
    etrCache[id] = { ...entry, at: Date.now() };
    const ids = Object.keys(etrCache).sort((a, b) => etrCache[a].at - etrCache[b].at);
    for (const old of ids.slice(0, Math.max(0, ids.length - ETR_CACHE_SIZE))) delete etrCache[old];
    await chrome.storage.local.set({ etrCache });
  });
  return cacheWrites;
}

// ---------- one job per port: a walkthrough or a follow-up question ----------
async function run(port, msg) {
  let closed = false;
  let stream = null;
  const isClosed = () => closed;
  const send = (m) => {
    if (!closed) port.postMessage(m);
  };
  port.onDisconnect.addListener(() => {
    closed = true;
    if (stream) stream.abort(); // the panel was closed: stop paying for tokens
  });

  const repo = RepoCore.repoOf(`https://github.com/${msg.repo && msg.repo.owner}/${msg.repo && msg.repo.repo}`);
  if (!repo) return send({ type: "error", code: "not-a-repo" });
  const ask = msg.type === "ask";
  if (ask && !RepoCore.question(msg.question)) return send({ type: "error", code: "empty-question" });

  const [{ etrKey }, { etrSettings }] = await Promise.all([chrome.storage.local.get("etrKey"), chrome.storage.sync.get("etrSettings")]);
  const settings = RepoCore.settings(etrSettings);
  const id = RepoCore.cacheKey(repo, settings);
  if (!ask && !msg.force) {
    const hit = await saved(id);
    if (hit) return send({ type: "cached", ...hit });
  }
  if (!etrKey) return send({ type: "error", code: "no-key" });

  let material = ask ? materials.get(`${repo.owner}/${repo.repo}`.toLowerCase()) : null;
  try {
    if (!material) material = await gather(repo, send, isClosed);
  } catch (err) {
    if (err instanceof GitHubError) return send({ type: "error", ...err.info });
    return send({ type: "error", code: "unknown", detail: String((err && err.message) || err) });
  }
  if (!material || closed) return;
  send({
    type: "source",
    branch: material.branch,
    files: material.files,
    treeFiles: material.treeFiles,
    truncated: material.truncated,
    model: settings.model
  });

  const question = ask ? { walkthrough: String(msg.walkthrough || ""), history: msg.history || [], question: msg.question } : null;
  let text = "";
  try {
    stream = client(etrKey).beta.messages.stream(RepoCore.request(settings, material.context, question));
    stream.on("text", (delta) => {
      text += delta;
      send({ type: "text", text: delta });
    });
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") {
      return send({ type: "error", code: "refusal", category: message.stop_details && message.stop_details.category });
    }
    const done = {
      model: message.model,
      stop: message.stop_reason,
      usage: message.usage,
      cost: RepoCore.cost(message.usage, message.model),
      links: RepoCore.links(text, material.index),
      branch: material.branch,
      files: material.files,
      treeFiles: material.treeFiles
    };
    // Only a finished walkthrough is saved; one cut off at the limit isn't.
    if (!ask && message.stop_reason === "end_turn") await remember(id, { text, ...done });
    send({ type: "done", ...done });
  } catch (err) {
    if (closed || err instanceof Anthropic.APIUserAbortError) return;
    send({ type: "error", ...explain(err) });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "explain") return;
  port.onMessage.addListener((msg) => {
    if (msg && (msg.type === "explain" || msg.type === "ask")) run(port, msg);
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === "etr-open-options") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg.type === "etr-check-key") {
    // Looking up a model costs nothing, and a wrong key fails it.
    (async () => {
      try {
        await client(msg.key).models.retrieve(ETR_DEFAULTS.model);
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
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["repo-core.js", "content.js"] }).catch(() => {});
  }
});
