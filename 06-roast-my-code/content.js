// Roast My Code content script: a 🔥 button on GitHub file and pull request
// pages, and a side panel the review streams into. It never sees the API key;
// the background downloads the code and talks to Claude.
(() => {
  const ID = "roast-my-code";
  const old = document.getElementById(ID);
  if (old) old.remove();
  if (window.__rmcStop) window.__rmcStop();

  // ---------- DOM helpers (no innerHTML: the review is written by a model) ----------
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

  const MESSAGES = {
    "no-key": ["Add your Anthropic API key first. It stays in this browser.", "Open settings"],
    "bad-key": ["Anthropic didn't accept your API key. Check it in settings.", "Open settings"],
    forbidden: ["Your API key can't use this model. Pick another one in settings.", "Open settings"],
    "rate-limit": ["Too many roasts at once. Wait a minute, then try again."],
    busy: ["Claude is busy right now. Try again in a moment."],
    offline: ["Couldn't reach Anthropic. Check your internet connection."],
    refusal: ["Claude declined to review this code."],
    "github-offline": ["Couldn't reach GitHub to download the code."],
    empty: ["This is empty. Nothing to roast."],
    binary: ["This looks like a binary file, not code."]
  };
  function describe(err) {
    if (MESSAGES[err.code]) return MESSAGES[err.code];
    if (err.code === "too-big") {
      const kb = Math.round(err.chars / 1000);
      return [`This is ${kb} KB of code. Roast My Code reviews up to ${RMC_MAX_CHARS / 1000} KB, and it won't send only part of it and pretend it read the rest.`];
    }
    if (err.code === "github") return [`GitHub didn't send the code (HTTP ${err.status}).`];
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

  const button = h("button", { class: "fab", type: "button", hidden: "" });
  const titleEl = h("p", { class: "what" });
  const closeBtn = h("button", { class: "close", type: "button", "aria-label": "Close the roast", text: "✕" });
  const scoreEl = h("div", { class: "score", hidden: "" });
  const statusEl = h("p", { class: "status", role: "status" });
  const reviewEl = h("div", { class: "review" });
  const errorEl = h("div", { class: "error", role: "alert", hidden: "" });
  const metaEl = h("p", { class: "meta" });
  const copyBtn = h("button", { type: "button", class: "ghost", text: "Copy" });
  const againBtn = h("button", { type: "button", class: "ghost", text: "Roast again" });
  const panel = h(
    "section",
    { class: "panel", role: "dialog", "aria-labelledby": "rmc-title", hidden: "" },
    h("header", {}, h("div", {}, h("h2", { id: "rmc-title", text: "🔥 Roast My Code" }), titleEl), scoreEl, closeBtn),
    h("div", { class: "body" }, statusEl, errorEl, reviewEl),
    h("footer", {}, metaEl, h("div", { class: "actions" }, copyBtn, againBtn))
  );
  root.append(button, panel);

  // ---------- state ----------
  let page = null; // what the current URL is, from RoastCore.pageKind
  let roasting = null; // { page, port, text, started }
  let lastHref = "";
  let renderTimer = 0;
  let tickTimer = 0;

  function syncPage() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    page = RoastCore.pageKind(location.href);
    button.hidden = !page;
    if (page) button.textContent = page.kind === "pr" ? "🔥 Roast this PR" : "🔥 Roast this file";
  }

  function render() {
    renderTimer = 0;
    reviewEl.replaceChildren(...RoastCore.markdown(roasting ? roasting.text : "").map(block));
  }
  function inline(parts) {
    return parts.map((p) =>
      p.t === "b" ? h("strong", {}, ...inline(p.parts || [{ t: "text", v: p.v }])) : p.t === "i" ? h("em", { text: p.v }) : p.t === "code" ? h("code", { text: p.v }) : document.createTextNode(p.v)
    );
  }
  function block(b) {
    if (b.type === "h") return h(`h${Math.min(b.level + 1, 4)}`, {}, ...inline(b.inline));
    if (b.type === "p") return h("p", {}, ...inline(b.inline));
    if (b.type === "code") return h("pre", {}, h("code", { text: b.text }));
    return h(b.type, {}, ...b.items.map((item) => h("li", {}, ...inline(item))));
  }

  function setStatus(text) {
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }
  function showError(err) {
    const [text, action] = describe(err);
    const parts = [h("p", { text })];
    if (action) parts.push(h("button", { type: "button", class: "ghost", text: action, onclick: () => chrome.runtime.sendMessage({ type: "rmc-open-options" }) }));
    errorEl.replaceChildren(...parts);
    errorEl.hidden = false;
  }

  function stopRoast() {
    if (roasting && roasting.port) {
      try {
        roasting.port.disconnect(); // the background aborts the request
      } catch (_) {}
      roasting.port = null;
    }
    clearInterval(tickTimer);
    tickTimer = 0;
  }

  function finish() {
    stopRoast();
    reviewEl.setAttribute("aria-busy", "false");
    againBtn.disabled = false;
  }

  function startRoast(target) {
    stopRoast();
    roasting = { page: target, port: null, text: "", started: Date.now() };
    titleEl.textContent = target.title;
    scoreEl.hidden = true;
    errorEl.hidden = true;
    metaEl.textContent = "";
    copyBtn.hidden = true;
    againBtn.disabled = true;
    reviewEl.replaceChildren();
    reviewEl.setAttribute("aria-busy", "true");
    setStatus(target.kind === "pr" ? "Downloading the diff…" : `Downloading ${target.name}…`);

    const port = chrome.runtime.connect({ name: "roast" });
    roasting.port = port;
    const mine = roasting;
    port.onMessage.addListener((msg) => {
      if (roasting !== mine) return;
      if (msg.type === "source") {
        const what = target.kind === "pr" ? `${msg.lines} lines of diff` : `${msg.lines} lines`;
        const model = (RMC_MODELS[msg.model] || {}).name || msg.model;
        const base = `${model} is reading ${what}…`;
        setStatus(base);
        tickTimer = setInterval(() => {
          if (!mine.text) setStatus(`${base} ${Math.round((Date.now() - mine.started) / 1000)}s`);
        }, 1000);
      } else if (msg.type === "text") {
        mine.text += msg.text;
        setStatus("");
        if (!renderTimer) renderTimer = setTimeout(render, 60);
      } else if (msg.type === "done") {
        clearTimeout(renderTimer);
        render();
        setStatus("");
        const n = RoastCore.score(mine.text);
        if (n != null) {
          scoreEl.textContent = `${n}/10`;
          scoreEl.dataset.level = n >= 8 ? "good" : n >= 5 ? "ok" : "bad";
          scoreEl.hidden = false;
        }
        const model = (RMC_MODELS[msg.model] || {}).name || msg.model;
        const u = msg.usage || {};
        metaEl.textContent = `${model} · ${(u.input_tokens || 0).toLocaleString("en")} in, ${(u.output_tokens || 0).toLocaleString("en")} out · ${RoastCore.money(msg.cost)}`;
        if (msg.stop === "max_tokens") metaEl.textContent += " · cut off at the length limit";
        copyBtn.hidden = false;
        finish();
      } else if (msg.type === "error") {
        clearTimeout(renderTimer);
        render();
        setStatus("");
        showError(msg);
        finish();
      }
    });
    port.onDisconnect.addListener(() => {
      if (roasting === mine && mine.port) {
        mine.port = null;
        setStatus("");
        showError({ code: "unknown", detail: "the extension stopped. Reload the page and try again." });
        finish();
      }
    });
    port.postMessage({ type: "roast", page: target });
  }

  function open() {
    if (!page) return;
    panel.hidden = false;
    button.hidden = true;
    startRoast(page);
    closeBtn.focus();
  }
  function close() {
    stopRoast();
    roasting = null;
    panel.hidden = true;
    button.hidden = !page;
    if (!button.hidden) button.focus();
  }

  button.addEventListener("click", open);
  closeBtn.addEventListener("click", close);
  againBtn.addEventListener("click", () => roasting && startRoast(roasting.page));
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(roasting ? roasting.text : "");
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

  window.__rmcStop = () => {
    stopRoast();
    clearInterval(watch);
    removeEventListener("popstate", syncPage);
    document.removeEventListener("turbo:load", syncPage);
    host.remove();
  };
  if (window.__RMC_TEST__) {
    window.__rmc = { host, root, get page() { return page; }, get text() { return roasting ? roasting.text : ""; }, syncPage };
  }

  function CSS() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      button { font: inherit; cursor: pointer; }
      button:focus-visible { outline: 3px solid #ffb347; outline-offset: 2px; }
      .fab {
        pointer-events: auto; position: fixed; right: 24px; bottom: 24px;
        font: 600 15px/1 system-ui, -apple-system, "Segoe UI", sans-serif;
        padding: 12px 18px; border: 0; border-radius: 999px; color: #1b0f05;
        background: linear-gradient(135deg, #ffb347, #ff5e3a); box-shadow: 0 6px 20px rgba(255, 94, 58, .45);
      }
      .fab:hover { transform: translateY(-1px); box-shadow: 0 8px 24px rgba(255, 94, 58, .6); }
      .panel {
        pointer-events: auto; position: fixed; top: 0; right: 0; bottom: 0; width: min(480px, 100vw);
        display: flex; flex-direction: column; background: #17120f; color: #f3ece6;
        font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif;
        border-left: 1px solid #3a2a20; box-shadow: -12px 0 40px rgba(0, 0, 0, .35);
      }
      header { display: flex; align-items: flex-start; gap: 12px; padding: 18px 20px 14px; border-bottom: 1px solid #33251c; }
      header > div:first-child { flex: 1; min-width: 0; }
      h2 { margin: 0; font-size: 19px; color: #ffb347; }
      .what { margin: 2px 0 0; color: #b9a89b; font-size: 13px; overflow-wrap: anywhere; }
      .close { border: 0; background: transparent; color: #b9a89b; font-size: 18px; width: 36px; height: 36px; border-radius: 8px; }
      .close:hover { background: #2a1f18; color: #fff; }
      .score { font: 700 18px/1 system-ui, sans-serif; padding: 8px 10px; border-radius: 10px; background: #3a2a20; }
      .score[data-level=good] { background: #1f4d2b; color: #b8f5c8; }
      .score[data-level=ok] { background: #4d3d14; color: #ffe08a; }
      .score[data-level=bad] { background: #5a1d14; color: #ffb4a6; }
      .body { flex: 1; overflow-y: auto; padding: 4px 20px 20px; }
      .status { color: #ffb347; margin: 16px 0; }
      .review h2, .review h3, .review h4 { color: #ffb347; font-size: 16px; margin: 20px 0 6px; }
      .review p { margin: 0 0 10px; }
      .review ul, .review ol { margin: 0 0 10px; padding-left: 20px; }
      .review li { margin: 0 0 6px; }
      .review code { font: 13px/1.4 ui-monospace, "Cascadia Code", Consolas, monospace; background: #2a1f18; padding: 1px 5px; border-radius: 4px; }
      .review pre { background: #0f0b09; border: 1px solid #33251c; border-radius: 8px; padding: 12px; overflow-x: auto; margin: 0 0 12px; }
      .review pre code { background: none; padding: 0; }
      .error { margin: 16px 0; padding: 12px 14px; border-radius: 10px; background: #3b1a14; border: 1px solid #6b2a1f; }
      .error p { margin: 0 0 8px; }
      footer { border-top: 1px solid #33251c; padding: 12px 20px; display: flex; align-items: center; gap: 12px; }
      .meta { flex: 1; margin: 0; color: #9c8b7e; font-size: 12px; }
      .actions { display: flex; gap: 8px; }
      .ghost { border: 1px solid #5a4030; background: transparent; color: #f3ece6; padding: 7px 12px; border-radius: 8px; font-size: 13px; }
      .ghost:hover { background: #2a1f18; }
      .ghost:disabled { opacity: .5; cursor: default; }
      @media (prefers-reduced-motion: reduce) { .fab:hover { transform: none; } }
    `;
  }
})();
