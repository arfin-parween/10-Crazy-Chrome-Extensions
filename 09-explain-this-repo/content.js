// Explain This Repo content script: a 🗺 button on GitHub repo pages and a
// side panel the walkthrough streams into, with follow-up questions under it.
// It never sees the API key; the background talks to GitHub and Claude.
(() => {
  const ID = "explain-this-repo";
  const old = document.getElementById(ID);
  if (old) old.remove();
  if (window.__etrStop) window.__etrStop();

  // ---------- DOM helpers (no innerHTML: the walkthrough is written by a model) ----------
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    el.append(...children);
    return el;
  }
  const n = (x) => (x || 0).toLocaleString("en");
  const modelName = (id) => (ETR_MODELS[id] || {}).name || id;

  const MESSAGES = {
    "no-key": ["Add your Anthropic API key first. It stays in this browser.", "Open settings"],
    "bad-key": ["Anthropic didn't accept your API key. Check it in settings.", "Open settings"],
    forbidden: ["Your API key can't use this model. Pick another one in settings.", "Open settings"],
    "rate-limit": ["Too many requests to Anthropic at once. Wait a minute, then try again."],
    busy: ["Claude is busy right now. Try again in a moment."],
    offline: ["Couldn't reach Anthropic. Check your internet connection."],
    refusal: ["Claude declined to explain this one."],
    "github-offline": ["Couldn't reach GitHub. Check your internet connection."],
    "gh-not-found": ["GitHub's API can't see this repo. Explain This Repo reads public repos only, and this one may be private."],
    "gh-empty": ["This repo is empty. There's nothing to explain yet."],
    "empty-question": ["Type a question first."],
    "not-a-repo": ["This page isn't a repo."]
  };
  function describe(err) {
    if (MESSAGES[err.code]) return MESSAGES[err.code];
    if (err.code === "gh-limit") {
      const at = err.reset ? ` It resets at ${new Date(err.reset * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.` : "";
      return [`GitHub allows 60 lookups an hour without signing in, and this browser has used them up.${at} Saved walkthroughs still open for free.`];
    }
    if (err.code === "github") return [`GitHub didn't answer (HTTP ${err.status}). Try again in a moment.`];
    if (err.code === "bad-request") return [`Anthropic rejected the request: ${err.detail || "no details"}`];
    return [`Something went wrong${err.status ? ` (HTTP ${err.status})` : ""}: ${err.detail || err.code}`];
  }

  // ---------- the button and the panel, in a shadow root ----------
  const host = h("div", { id: ID });
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483000; pointer-events: none;";
  const root = host.attachShadow({ mode: "open" });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS());
    root.adoptedStyleSheets = [sheet];
  } catch (_) {
    root.append(h("style", { text: CSS() }));
  }

  const button = h("button", { class: "fab", type: "button", hidden: "", text: "🗺 Explain this repo" });
  const titleEl = h("p", { class: "what" });
  const closeBtn = h("button", { class: "close", type: "button", "aria-label": "Close the walkthrough", text: "✕" });
  const statusEl = h("p", { class: "status", role: "status" });
  const errorEl = h("div", { class: "error", role: "alert", hidden: "" });
  const docEl = h("div", { class: "doc" });
  const linksEl = h("p", { class: "links", hidden: "" });
  const readList = h("ul");
  const readSummary = h("summary");
  const readEl = h("details", { class: "read", hidden: "" }, readSummary, readList);
  const qaEl = h("div", { class: "qa" });
  const body = h("div", { class: "body" }, statusEl, errorEl, docEl, linksEl, readEl, qaEl);
  const askInput = h("input", { class: "ask-input", type: "text", maxlength: String(ETR_LIMITS.question), placeholder: "Ask about this repo…", "aria-label": "Ask a question about this repo" });
  const askBtn = h("button", { class: "ask-btn", type: "submit", text: "Ask" });
  const askForm = h("form", { class: "ask" }, askInput, askBtn);
  const metaEl = h("p", { class: "meta" });
  const copyBtn = h("button", { type: "button", class: "ghost", text: "Copy" });
  const againBtn = h("button", { type: "button", class: "ghost", text: "Explain again" });
  const panel = h(
    "section",
    { class: "panel", role: "dialog", "aria-labelledby": "etr-title", hidden: "" },
    h("header", {}, h("div", {}, h("h2", { id: "etr-title", text: "🗺 Explain This Repo" }), titleEl), closeBtn),
    body,
    h("footer", {}, askForm, h("div", { class: "row" }, metaEl, h("div", { class: "actions" }, copyBtn, againBtn)))
  );
  root.append(button, panel);

  // ---------- state ----------
  let page = null; // the repo this URL is in, from RepoCore.repoOf
  let lastHref = "";
  let shownRepo = null; // the repo in the panel
  let walk = null; // { text, done, branch, links }
  let history = []; // finished follow-ups: [{ q, a }]
  let job = null; // the running request: { port, kind, text, started, out }
  let renderTimer = 0;
  let tickTimer = 0;

  function syncPage() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    page = RepoCore.repoOf(location.href);
    button.hidden = !page || !panel.hidden;
  }

  // ---------- rendering Markdown, with paths turned into links ----------
  function renderInto(el, text, links, branch) {
    el.replaceChildren(...RepoCore.markdown(text).map((b) => block(b, links || {}, branch)));
  }
  function inline(parts, links, branch) {
    return parts.map((p) => {
      if (p.t === "b") return h("strong", {}, ...inline(p.parts || [{ t: "text", v: p.v }], links, branch));
      if (p.t === "i") return h("em", { text: p.v });
      if (p.t !== "code") return document.createTextNode(p.v);
      const link = links[p.v];
      if (link && !link.missing && shownRepo && branch) {
        return h("a", { class: "path", href: RepoCore.href(shownRepo, branch, link), title: link.path }, h("code", { text: p.v }));
      }
      if (link && link.missing) {
        return h("span", { class: "missing", title: "Not in this repo's file tree" }, h("code", { text: p.v }), h("span", { class: "sr-only", text: " (not found in this repo)" }));
      }
      return h("code", { text: p.v });
    });
  }
  function block(b, links, branch) {
    if (b.type === "h") return h(`h${Math.min(b.level + 1, 4)}`, {}, ...inline(b.inline, links, branch));
    if (b.type === "p") return h("p", {}, ...inline(b.inline, links, branch));
    if (b.type === "code") return h("pre", {}, h("code", { text: b.text }));
    return h(b.type, {}, ...b.items.map((item) => h("li", {}, ...inline(item, links, branch))));
  }

  function setStatus(text) {
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }
  function showError(err, where = errorEl) {
    const [text, action] = describe(err);
    const parts = [h("p", { text })];
    if (action) parts.push(h("button", { type: "button", class: "ghost", text: action, onclick: () => chrome.runtime.sendMessage({ type: "etr-open-options" }) }));
    where.replaceChildren(...parts);
    where.hidden = false;
  }
  function showLinks(links) {
    const { found, missing } = RepoCore.linkCounts(links);
    const bits = [];
    if (found) bits.push(`🔗 ${found} ${found === 1 ? "path links" : "paths link"} to real files`);
    if (missing) bits.push(`⚠ ${missing} ${missing === 1 ? "path isn't" : "paths aren't"} in this repo`);
    linksEl.textContent = bits.join(" · ");
    linksEl.hidden = !bits.length;
  }
  function showRead(files, treeFiles) {
    if (!files || !files.length) return (readEl.hidden = true);
    readSummary.textContent = `What Claude read: ${files.length} files and a tree of ${n(treeFiles)}`;
    readList.replaceChildren(...files.map((f) => h("li", {}, h("code", { text: f.path }), f.cut ? " (first part)" : "")));
    readEl.hidden = false;
  }
  function usageText(u) {
    const cached = u.cache_read_input_tokens || 0;
    const written = u.cache_creation_input_tokens || 0;
    const input = (u.input_tokens || 0) + cached + written;
    return `${n(input)} in${cached ? ` (${n(cached)} from cache)` : ""}, ${n(u.output_tokens)} out`;
  }
  function busy() {
    return !!job;
  }
  function syncButtons() {
    againBtn.disabled = busy();
    askBtn.disabled = busy() || !walk || !walk.done;
    askInput.disabled = !walk || !walk.done;
    copyBtn.hidden = !walk || !walk.done;
  }

  // ---------- one request at a time ----------
  function stopJob() {
    if (job && job.port) {
      try {
        job.port.disconnect(); // the background aborts the request
      } catch (_) {}
    }
    job = null;
    clearInterval(tickTimer);
    tickTimer = 0;
    clearTimeout(renderTimer);
    renderTimer = 0;
  }

  function startJob(kind, msg, handlers) {
    stopJob();
    const port = chrome.runtime.connect({ name: "explain" });
    const mine = { port, kind, text: "", started: Date.now() };
    job = mine;
    syncButtons();
    const end = () => {
      if (job !== mine) return;
      clearInterval(tickTimer);
      tickTimer = 0;
      job = null;
      syncButtons();
    };
    port.onMessage.addListener((m) => {
      if (job !== mine) return;
      if (m.type === "stage") {
        setStatus(
          m.stage === "repo" ? `Looking up ${shownRepo.title} on GitHub…` : m.stage === "tree" ? `Reading the file tree of ${m.branch}…` : `Downloading ${m.count} key files…`
        );
      } else if (m.type === "source") {
        const base = kind === "ask" ? `${modelName(m.model)} is thinking about your question…` : `${modelName(m.model)} is reading ${m.files.length} files and a tree of ${n(m.treeFiles)} files…`;
        setStatus(base);
        handlers.source && handlers.source(m);
        tickTimer = setInterval(() => {
          if (!mine.text) setStatus(`${base} ${Math.round((Date.now() - mine.started) / 1000)}s`);
        }, 1000);
      } else if (m.type === "text") {
        mine.text += m.text;
        setStatus("");
        if (!renderTimer) renderTimer = setTimeout(() => ((renderTimer = 0), handlers.render(mine.text)), 60);
      } else if (m.type === "cached") {
        setStatus("");
        end();
        handlers.cached(m);
      } else if (m.type === "done") {
        clearTimeout(renderTimer);
        renderTimer = 0;
        setStatus("");
        mine.port = null;
        end();
        handlers.done(mine.text, m);
      } else if (m.type === "error") {
        clearTimeout(renderTimer);
        renderTimer = 0;
        handlers.render(mine.text);
        setStatus("");
        mine.port = null;
        end();
        handlers.error(m);
      }
    });
    port.onDisconnect.addListener(() => {
      if (job === mine && mine.port) {
        mine.port = null;
        setStatus("");
        end();
        handlers.error({ code: "unknown", detail: "the extension stopped. Reload the page and try again." });
      }
    });
    port.postMessage(msg);
  }

  function explainRepo(force) {
    walk = { text: "", done: false, branch: null, links: {} };
    history = [];
    qaEl.replaceChildren();
    docEl.replaceChildren();
    docEl.setAttribute("aria-busy", "true");
    errorEl.hidden = true;
    linksEl.hidden = true;
    readEl.hidden = true;
    metaEl.textContent = "";
    setStatus(`Looking up ${shownRepo.title} on GitHub…`);
    const mine = walk;
    const finish = (text, m, cached) => {
      if (walk !== mine) return;
      Object.assign(mine, { text, done: true, branch: m.branch, links: m.links || {} });
      renderInto(docEl, text, mine.links, mine.branch);
      docEl.setAttribute("aria-busy", "false");
      titleEl.textContent = `${shownRepo.title} · ${m.branch}`;
      showLinks(mine.links);
      showRead(m.files, m.treeFiles);
      const when = cached ? new Date(m.at).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "";
      metaEl.textContent = cached
        ? `Saved on ${when} · free · ${modelName(m.model)} first cost ${RepoCore.money(m.cost)}. Explain again for a fresh one.`
        : `${modelName(m.model)} · ${usageText(m.usage || {})} · ${RepoCore.money(m.cost)}`;
      if (m.stop === "max_tokens") metaEl.textContent += " · cut off at the length limit";
      syncButtons();
    };
    startJob("explain", { type: "explain", repo: shownRepo, force: !!force }, {
      source: (m) => (titleEl.textContent = `${shownRepo.title} · ${m.branch}`),
      render: (text) => renderInto(docEl, text, {}, null),
      cached: (m) => finish(m.text, m, true),
      done: (text, m) => finish(text, m, false),
      error: (err) => {
        docEl.setAttribute("aria-busy", "false");
        showError(err);
      }
    });
  }

  function ask(question) {
    const q = RepoCore.question(question);
    if (!q || !walk || !walk.done || busy()) return;
    askInput.value = "";
    const answer = h("div", { class: "answer", "aria-busy": "true" });
    const note = h("p", { class: "answer-meta" });
    const err = h("div", { class: "error", role: "alert", hidden: "" });
    const item = h("div", { class: "qa-item" }, h("p", { class: "q", text: q }), answer, err, note);
    qaEl.append(item);
    item.scrollIntoView({ block: "nearest" });
    const prior = history.slice();
    startJob("ask", { type: "ask", repo: shownRepo, walkthrough: walk.text, history: prior, question: q }, {
      render: (text) => renderInto(answer, text, {}, null),
      done: (text, m) => {
        renderInto(answer, text, m.links, m.branch || walk.branch);
        answer.setAttribute("aria-busy", "false");
        note.textContent = `${usageText(m.usage || {})} · ${RepoCore.money(m.cost)}`;
        history.push({ q, a: text });
      },
      error: (e) => {
        answer.setAttribute("aria-busy", "false");
        showError(e, err);
      }
    });
  }

  function open() {
    if (!page) return;
    shownRepo = page;
    titleEl.textContent = page.title;
    panel.hidden = false;
    button.hidden = true;
    explainRepo(false);
    closeBtn.focus();
  }
  function close() {
    stopJob();
    walk = null;
    panel.hidden = true;
    button.hidden = !page;
    if (!button.hidden) button.focus();
  }

  button.addEventListener("click", open);
  closeBtn.addEventListener("click", close);
  againBtn.addEventListener("click", () => shownRepo && explainRepo(true));
  askForm.addEventListener("submit", (e) => {
    e.preventDefault();
    ask(askInput.value);
  });
  copyBtn.addEventListener("click", async () => {
    const text = [walk ? walk.text : ""].concat(history.map((x) => `## ${x.q}\n\n${x.a}`)).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "Copied";
    } catch (_) {
      copyBtn.textContent = "Couldn't copy";
    }
    setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });

  // GitHub changes pages without reloading, so keep an eye on the address.
  const watch = setInterval(syncPage, 500);
  addEventListener("popstate", syncPage);
  document.addEventListener("turbo:load", syncPage);
  syncPage();
  document.documentElement.appendChild(host);

  window.__etrStop = () => {
    stopJob();
    clearInterval(watch);
    removeEventListener("popstate", syncPage);
    document.removeEventListener("turbo:load", syncPage);
    host.remove();
  };
  if (window.__ETR_TEST__) {
    window.__etr = { host, root, get page() { return page; }, get walk() { return walk; }, get history() { return history; }, syncPage };
  }

  function CSS() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      button, input { font: inherit; }
      button { cursor: pointer; }
      button:focus-visible, input:focus-visible, a:focus-visible, summary:focus-visible { outline: 3px solid #5eead4; outline-offset: 2px; }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      .fab {
        pointer-events: auto; position: fixed; right: 24px; bottom: 24px;
        font: 600 15px/1 system-ui, -apple-system, "Segoe UI", sans-serif;
        padding: 12px 18px; border: 0; border-radius: 999px; color: #04201c;
        background: linear-gradient(135deg, #5eead4, #38bdf8); box-shadow: 0 6px 20px rgba(14, 165, 233, .4);
      }
      .fab:hover { transform: translateY(-1px); box-shadow: 0 8px 24px rgba(14, 165, 233, .55); }
      .panel {
        pointer-events: auto; position: fixed; top: 0; right: 0; bottom: 0; width: min(520px, 100vw);
        display: flex; flex-direction: column; background: #0d1522; color: #e6edf6;
        font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif;
        border-left: 1px solid #22324a; box-shadow: -12px 0 40px rgba(0, 0, 0, .35);
      }
      header { display: flex; align-items: flex-start; gap: 12px; padding: 18px 20px 14px; border-bottom: 1px solid #1f2d42; }
      header > div:first-child { flex: 1; min-width: 0; }
      h2 { margin: 0; font-size: 19px; color: #5eead4; }
      .what { margin: 2px 0 0; color: #93a4bd; font-size: 13px; overflow-wrap: anywhere; }
      .close { border: 0; background: transparent; color: #93a4bd; font-size: 18px; width: 36px; height: 36px; border-radius: 8px; }
      .close:hover { background: #172235; color: #fff; }
      .body { flex: 1; overflow-y: auto; padding: 4px 20px 20px; }
      .status { color: #5eead4; margin: 16px 0; }
      .doc h2, .doc h3, .doc h4, .answer h3, .answer h4 { color: #5eead4; font-size: 16px; margin: 20px 0 6px; }
      .doc p, .answer p { margin: 0 0 10px; }
      .doc ul, .doc ol, .answer ul, .answer ol { margin: 0 0 10px; padding-left: 22px; }
      .doc li, .answer li { margin: 0 0 6px; }
      code { font: 13px/1.4 ui-monospace, "Cascadia Code", Consolas, monospace; background: #172235; padding: 1px 5px; border-radius: 4px; }
      pre { background: #070c14; border: 1px solid #1f2d42; border-radius: 8px; padding: 12px; overflow-x: auto; margin: 0 0 12px; }
      pre code { background: none; padding: 0; white-space: pre; }
      a.path { color: #7dd3fc; text-decoration: none; }
      a.path code { color: #7dd3fc; background: #10263a; border-bottom: 1px solid #2c6a93; }
      a.path:hover code { background: #163550; }
      .missing code { color: #fcd34d; background: #2b2410; text-decoration: underline dotted #fcd34d; }
      .missing::after { content: " ⚠"; color: #fcd34d; font-size: 12px; }
      .links { color: #93a4bd; font-size: 13px; margin: 14px 0 0; padding-top: 12px; border-top: 1px solid #1f2d42; }
      .read { margin: 10px 0 0; color: #93a4bd; font-size: 13px; }
      .read summary { cursor: pointer; }
      .read ul { margin: 8px 0 0; padding-left: 20px; columns: 2; }
      .read li { margin: 0 0 2px; break-inside: avoid; }
      .read code { font-size: 12px; }
      .qa-item { margin: 18px 0 0; padding: 14px 0 0; border-top: 1px solid #1f2d42; }
      .q { margin: 0 0 10px; font-weight: 600; color: #fff; background: #172235; border-radius: 10px; padding: 8px 12px; display: inline-block; }
      .q::before { content: "🙋 "; }
      .answer-meta { color: #7b8aa3; font-size: 12px; margin: 0; }
      .error { margin: 16px 0; padding: 12px 14px; border-radius: 10px; background: #3a1620; border: 1px solid #6b2433; }
      .error p { margin: 0 0 8px; }
      footer { border-top: 1px solid #1f2d42; padding: 12px 20px; }
      .ask { display: flex; gap: 8px; margin-bottom: 10px; }
      .ask-input { flex: 1; min-width: 0; padding: 9px 12px; border-radius: 10px; border: 1px solid #2b3d58; background: #070c14; color: #e6edf6; }
      .ask-input:disabled { opacity: .5; }
      .ask-btn { border: 0; border-radius: 10px; padding: 9px 16px; font-weight: 600; color: #04201c; background: #5eead4; }
      .ask-btn:disabled { opacity: .45; cursor: default; }
      .row { display: flex; align-items: center; gap: 12px; }
      .meta { flex: 1; margin: 0; color: #7b8aa3; font-size: 12px; }
      .actions { display: flex; gap: 8px; }
      .ghost { border: 1px solid #2b3d58; background: transparent; color: #e6edf6; padding: 7px 12px; border-radius: 8px; font-size: 13px; white-space: nowrap; }
      .ghost:hover { background: #172235; }
      .ghost:disabled { opacity: .5; cursor: default; }
      @media (prefers-reduced-motion: reduce) { .fab:hover { transform: none; } }
    `;
  }
})();
