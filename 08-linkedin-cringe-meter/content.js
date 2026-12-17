// LinkedIn Cringe Meter content script. Puts a 📈 pill on every feed post;
// click it and a meter shows how hard the post is trying. It never sees the
// API key: the background asks Claude.
(() => {
  if (window.__lcmStop) window.__lcmStop();

  // LinkedIn's feed, as of late 2026. If these change, right-click still works.
  const POSTS = ".feed-shared-update-v2, [role='article'][data-urn^='urn:li:activity']";
  const TEXT = ".update-components-update-v2__commentary, .update-components-text, .feed-shared-inline-show-more-text, .feed-shared-text";
  const QUOTED = ".feed-shared-update-v2__update-content-wrapper, .update-components-mini-update-v2"; // a reshared post inside a post
  const COMMENTS = ".comments-comment-entity, .comments-comments-list, .comments-comment-item";
  const SKIP = ".visually-hidden, .feed-shared-inline-show-more-text__see-more-less-toggle, button, script, style, .lcm-host";
  const AUTO_DELAY = 1500; // ms a post must stay on screen before it's scored by itself
  const AUTO_AT_ONCE = 2;

  // ---------- DOM helpers (no innerHTML: the results are written by a model) ----------
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...children.filter((c) => c != null && c !== false));
    return el;
  }
  function shadowHost(css) {
    const host = h("div", { class: "lcm-host" });
    const root = host.attachShadow({ mode: "open" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
    } catch (_) {
      root.append(h("style", { text: css }));
    }
    // Clicks inside are ours: LinkedIn opens the post when its body is clicked.
    for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "keydown"]) host.addEventListener(type, (e) => e.stopPropagation());
    return { host, root };
  }

  const MESSAGES = {
    "no-key": ["Add your Anthropic API key first. It stays in this browser.", "Open settings"],
    "bad-key": ["Anthropic didn't accept your API key. Check it in settings.", "Open settings"],
    forbidden: ["Your API key can't use this model. Pick another one in settings.", "Open settings"],
    "rate-limit": ["Too many requests at once. Wait a minute."],
    busy: ["Claude is busy right now. Try again in a bit."],
    offline: ["Couldn't reach Anthropic. Check your internet connection."],
    refusal: ["Claude declined to rate this one."],
    "bad-json": ["Claude's answer didn't come out right. Try again."],
    "cut-off": ["Claude's answer was cut off. Try again."],
    "too-short": ["Too short to judge. Say more, then we'll talk."],
    "too-long": ["That's longer than any LinkedIn post. Select less."],
    empty: ["Select some text first, then right-click it."]
  };
  function describe(res) {
    if (MESSAGES[res.code]) return MESSAGES[res.code];
    if (res.code === "bad-request") return [`Anthropic rejected the request: ${res.detail || "no details"}`];
    return [`Something went wrong${res.status ? ` (HTTP ${res.status})` : ""}: ${res.detail || res.code}`];
  }

  // ---------- reading a post ----------
  // The text as it's shown: <br> and blocks become line breaks (one-line
  // paragraphs are half of what makes broetry), screen-reader copies and
  // "see more" buttons are left out.
  function textOf(el) {
    let out = "";
    const walk = (n) => {
      if (n.nodeType === 3) {
        out += n.nodeValue;
        return;
      }
      if (n.nodeType !== 1 || n.matches(SKIP)) return;
      if (n.tagName === "BR") {
        out += "\n";
        return;
      }
      const block = /^(P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE)$/.test(n.tagName);
      if (block && out && !out.endsWith("\n")) out += "\n";
      for (const c of n.childNodes) walk(c);
      if (block && !out.endsWith("\n")) out += "\n";
    };
    walk(el);
    return CringeCore.clean(out);
  }
  // The author's own words: not a reshared post inside it, not the comments.
  // A plain reshare with nothing added gets the reshared post's words.
  function textElementOf(post) {
    const all = [...post.querySelectorAll(TEXT)].filter((el) => !el.closest(COMMENTS) && !el.parentElement.closest(TEXT));
    const own = all.find((el) => !el.closest(QUOTED) || !post.contains(el.closest(QUOTED)));
    return own || all[0] || null;
  }

  // ---------- state ----------
  let settings = CringeCore.settings();
  const posts = new Map(); // post element → { host, root, pill, panel, text, status, res, open }
  let visible = null; // IntersectionObserver, only when "auto" is on
  const timers = new Map();
  let inFlight = 0;
  const queue = [];
  let autoBlocked = false;

  function request(text) {
    return chrome.runtime
      .sendMessage({ type: "lcm-score", text })
      .then((res) => res || { ok: false, code: "unknown", detail: "no answer from the extension" })
      .catch((err) => ({ ok: false, code: "unknown", detail: String((err && err.message) || err) }));
  }

  // ---------- one post ----------
  function mount(post) {
    const known = posts.get(post);
    if (known) {
      // LinkedIn re-renders posts now and then; put the meter back where it was.
      if (known.host.isConnected && known.textEl.isConnected) return;
      const textEl = known.textEl.isConnected && post.contains(known.textEl) ? known.textEl : textElementOf(post);
      if (!textEl) return;
      // A copied subtree may carry a dead copy of our host (no shadow root).
      for (const stray of post.querySelectorAll(".lcm-host")) if (stray !== known.host) stray.remove();
      known.textEl = textEl;
      textEl.before(known.host);
      return;
    }
    const textEl = textElementOf(post);
    if (!textEl) return; // a photo or video with no words: nothing to judge
    const { host, root } = shadowHost(CSS());
    host.style.cssText = "all: initial; display: block; margin: 2px 0 8px;";
    const pill = h("button", { class: "pill", type: "button", "aria-expanded": "false" });
    const panel = h("div", { class: "panel", role: "region", "aria-label": "Cringe meter", hidden: true });
    root.append(pill, panel);
    const entry = { post, host, root, pill, panel, textEl, status: "idle", res: null, open: false };
    posts.set(post, entry);
    pill.addEventListener("click", () => {
      if (entry.status === "idle" || entry.status === "error") return run(entry);
      if (entry.status === "done") {
        entry.open = !entry.open;
        draw(entry);
      }
    });
    textEl.before(host);
    draw(entry);
    if (visible) visible.observe(post);
  }

  async function run(entry, fromAuto = false) {
    entry.text = textOf(entry.textEl);
    const check = CringeCore.check(entry.text);
    if (!check.ok) {
      if (fromAuto) return; // don't open a "too short" note nobody asked for
      entry.status = "error";
      entry.res = { ok: false, code: check.reason };
      entry.open = true;
      return draw(entry);
    }
    entry.status = "loading";
    draw(entry);
    const res = await request(entry.text);
    entry.res = res;
    entry.status = res.ok ? "done" : "error";
    // Opened by a click: show the whole meter. Scored while scrolling: just the pill.
    entry.open = !fromAuto;
    // Without a working key every post would fail the same way: stop trying.
    if (fromAuto && ["no-key", "bad-key", "forbidden"].includes(res.code)) autoBlocked = true;
    draw(entry);
  }

  function draw(entry) {
    const { pill, panel, status, res } = entry;
    pill.disabled = status === "loading";
    pill.dataset.state = status;
    if (status === "loading") pill.textContent = "📈 Measuring…";
    else if (status === "done" && res.result.sensitive) pill.textContent = "📈 🤝 Not rating this one";
    else if (status === "done") {
      const l = CringeCore.level(res.result.score);
      pill.textContent = `📈 ${res.result.score}/100 · ${l.emoji} ${l.label}`;
      pill.dataset.level = String(LCM_LEVELS.indexOf(l));
    } else if (status === "error" && !entry.open) pill.textContent = "📈 ⚠ Couldn't check";
    else pill.textContent = "📈 Cringe check";
    pill.title = status === "error" ? describe(res)[0] : "";
    pill.setAttribute("aria-expanded", String(entry.open && status !== "idle" && status !== "loading"));
    if (!entry.open || status === "idle" || status === "loading") {
      panel.hidden = true;
      panel.replaceChildren();
      return;
    }
    panel.hidden = false;
    panel.replaceChildren(...(status === "done" ? resultView(res) : errorView(res, () => run(entry))));
  }

  function resultView(res) {
    const r = res.result;
    const meta = h("p", { class: "meta", text: [(LCM_MODELS[res.model] || {}).name || res.model, res.cached ? "already scored, free" : CringeCore.money(res.cost)].filter(Boolean).join(" · ") });
    if (r.sensitive) {
      return [h("p", { class: "kind" }, h("strong", { text: "🤝 Not rating this one. " }), r.verdict), meta];
    }
    const l = CringeCore.level(r.score);
    const needle = h("div", { class: "needle" });
    needle.style.setProperty("left", `${r.score}%`);
    return [
      h(
        "div",
        { class: "meter", role: "meter", "aria-label": "Cringe score", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(r.score), "aria-valuetext": `${r.score} out of 100, ${l.label}` },
        h("div", { class: "track" }, needle),
        h("div", { class: "scale" }, h("span", { text: "🧊 0" }), h("span", { text: "100 💀" }))
      ),
      h("p", { class: "score" }, h("span", { class: "num", text: String(r.score) }), h("span", { class: "of", text: "/100" }), " ", h("span", { class: "label", text: `${l.emoji} ${l.label}` })),
      h("p", { class: "verdict", text: r.verdict }),
      r.tropes.length
        ? h("ul", { class: "tropes" }, ...r.tropes.map((t) => h("li", {}, h("strong", { text: t.name }), " ", h("q", { text: t.quote }), t.why ? h("span", { class: "why", text: ` ${t.why}` }) : null)))
        : null,
      r.translation ? h("p", { class: "translation" }, h("span", { class: "tl", text: "🗣 In plain words: " }), r.translation) : null,
      meta
    ];
  }

  function errorView(res, retry) {
    const [text, action] = describe(res);
    const canRetry = !["too-short", "too-long", "empty", "no-key", "bad-key", "forbidden"].includes(res.code);
    return [
      h("p", { class: "error", role: "alert", text }),
      h(
        "div",
        { class: "actions" },
        action ? h("button", { type: "button", class: "ghost", text: action, onclick: () => chrome.runtime.sendMessage({ type: "lcm-open-options" }) }) : null,
        canRetry && retry ? h("button", { type: "button", class: "ghost", text: "Try again", onclick: retry }) : null
      )
    ];
  }

  // ---------- scoring while scrolling (the "auto" setting) ----------
  function pump() {
    while (inFlight < AUTO_AT_ONCE && queue.length && !autoBlocked) {
      const entry = queue.shift();
      if (entry.status !== "idle") continue;
      inFlight++;
      run(entry, true).finally(() => {
        inFlight--;
        pump();
      });
    }
  }
  function startAuto() {
    if (visible) return;
    visible = new IntersectionObserver(
      (items) => {
        for (const it of items) {
          const entry = posts.get(it.target);
          if (!entry) continue;
          if (it.isIntersecting && entry.status === "idle" && !timers.has(entry)) {
            timers.set(
              entry,
              setTimeout(() => {
                timers.delete(entry);
                if (entry.status === "idle" && !queue.includes(entry)) {
                  queue.push(entry);
                  pump();
                }
              }, AUTO_DELAY)
            );
          } else if (!it.isIntersecting && timers.has(entry)) {
            // Scrolled past it quickly: not worth paying for.
            clearTimeout(timers.get(entry));
            timers.delete(entry);
          }
        }
      },
      { threshold: 0.6 }
    );
    for (const post of posts.keys()) visible.observe(post);
  }
  function stopAuto() {
    if (visible) visible.disconnect();
    visible = null;
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    queue.length = 0;
  }

  // ---------- right-click on selected text ----------
  let floating = null;
  function selectionCard(text) {
    if (!floating) {
      const { host, root } = shadowHost(CSS());
      host.style.cssText = "all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; display: block; width: min(400px, calc(100vw - 40px));";
      const card = h("section", { class: "card", role: "dialog", "aria-labelledby": "lcm-sel-title" });
      root.append(card);
      floating = { host, root, card };
      card.addEventListener("keydown", (e) => e.key === "Escape" && closeCard());
    }
    document.documentElement.append(floating.host);
    const close = h("button", { type: "button", class: "close", "aria-label": "Close", text: "✕", onclick: closeCard });
    const head = h("header", {}, h("h2", { id: "lcm-sel-title", text: "📈 Cringe check" }), close);
    const body = h("div", { class: "panel" });
    floating.card.replaceChildren(head, body);
    close.focus();
    const go = async () => {
      const check = CringeCore.check(text);
      if (!check.ok) return body.replaceChildren(...errorView({ ok: false, code: check.reason }));
      body.replaceChildren(h("p", { class: "status", role: "status", text: "Measuring…" }));
      const res = await request(text);
      if (!floating || !floating.host.isConnected || floating.card.querySelector(".panel") !== body) return;
      body.replaceChildren(...(res.ok ? resultView(res) : errorView(res, go)));
    };
    go();
  }
  function closeCard() {
    if (floating) floating.host.remove();
  }
  function onMessage(msg) {
    if (!msg || msg.type !== "lcm-selection") return;
    // The page's own selection keeps the line breaks; Chrome's copy flattens them.
    const own = String(window.getSelection() || "");
    selectionCard(CringeCore.clean(own.trim() ? own : msg.text));
  }
  chrome.runtime.onMessage.addListener(onMessage);

  // ---------- following the feed ----------
  function scan() {
    for (const post of document.querySelectorAll(POSTS)) {
      // A reshared post nested in another isn't a post of its own.
      if (post.parentElement && post.parentElement.closest(POSTS)) continue;
      mount(post);
    }
  }
  let pending = 0;
  const changes = new MutationObserver(() => {
    // The feed grows as you scroll; look for new posts, a little later.
    if (!pending) pending = setTimeout(() => ((pending = 0), scan()), 300);
  });

  function apply(next) {
    settings = next;
    autoBlocked = false; // a settings change may have been the fix
    if (settings.auto) startAuto();
    else stopAuto();
  }
  let ready = false;
  chrome.storage.sync
    .get("lcmSettings")
    .catch(() => ({}))
    .then(({ lcmSettings }) => {
      ready = true;
      apply(CringeCore.settings(lcmSettings));
      scan();
      changes.observe(document.body, { childList: true, subtree: true });
    });
  chrome.storage.onChanged.addListener(onSettings);
  function onSettings(ch, area) {
    if (ready && area === "sync" && ch.lcmSettings) apply(CringeCore.settings(ch.lcmSettings.newValue));
  }

  window.__lcmStop = () => {
    changes.disconnect();
    stopAuto();
    clearTimeout(pending);
    chrome.runtime.onMessage.removeListener(onMessage);
    chrome.storage.onChanged.removeListener(onSettings);
    for (const e of posts.values()) e.host.remove();
    posts.clear();
    closeCard();
  };
  if (window.__LCM_TEST__) {
    window.__lcm = { posts, scan, get settings() { return settings; }, get floating() { return floating; }, textOf, textElementOf };
  }

  function CSS() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      button { font: inherit; cursor: pointer; }
      button:focus-visible { outline: 3px solid #7cc4ff; outline-offset: 2px; }
      .pill {
        font: 600 13px/1 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
        padding: 7px 12px; border-radius: 999px; border: 1px solid #c9d3e3; background: #f3f6fb; color: #1d2633;
      }
      .pill:hover:not(:disabled) { background: #e6edf8; }
      .pill:disabled { cursor: progress; opacity: .8; }
      .pill[data-state=done] { border-color: transparent; color: #fff; background: #4b5563; }
      .pill[data-level="0"] { background: #2f7d6d; }
      .pill[data-level="1"] { background: #5f8a2e; }
      .pill[data-level="2"] { background: #b7791f; }
      .pill[data-level="3"] { background: #c2410c; }
      .pill[data-level="4"] { background: #b91c1c; }
      .panel, .card {
        font: 14px/1.5 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; color: #1d2633;
      }
      .panel { margin-top: 8px; padding: 12px 14px; border-radius: 12px; background: #fbfcfe; border: 1px solid #dde4ef; }
      .card { background: #fff; border-radius: 14px; padding: 14px 16px; box-shadow: 0 12px 40px rgba(15, 23, 42, .28); border-top: 5px solid #b91c1c; }
      .card .panel { margin: 0; padding: 0; border: 0; background: none; }
      header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
      h2 { margin: 0; font-size: 16px; }
      .close { border: 0; background: none; font-size: 16px; padding: 4px 8px; border-radius: 8px; color: #4b5563; }
      .close:hover { background: #eef2f7; }
      .meter { margin: 2px 0 6px; }
      .track { position: relative; height: 10px; border-radius: 999px; background: linear-gradient(90deg, #2f7d6d, #5f8a2e 25%, #d69e2e 50%, #c2410c 72%, #b91c1c); }
      .needle { position: absolute; top: -4px; width: 4px; height: 18px; margin-left: -2px; border-radius: 2px; background: #111827; box-shadow: 0 0 0 2px #fff; }
      .scale { display: flex; justify-content: space-between; font-size: 11px; color: #6b7280; margin-top: 4px; }
      .score { margin: 0; display: flex; align-items: baseline; gap: 4px; flex-wrap: wrap; }
      .num { font-size: 30px; font-weight: 800; line-height: 1.1; }
      .of { color: #6b7280; font-weight: 600; }
      .label { font-weight: 700; margin-left: 6px; }
      .verdict { margin: 4px 0 8px; font-size: 15px; font-style: italic; }
      .tropes { margin: 0 0 8px; padding-left: 18px; }
      .tropes li { margin: 4px 0; }
      q { background: #fff3c4; padding: 0 3px; border-radius: 3px; }
      .why { color: #4b5563; }
      .translation { margin: 0 0 6px; padding: 8px 10px; border-radius: 8px; background: #eef4ff; }
      .tl { font-weight: 700; }
      .kind { margin: 0 0 6px; }
      .meta { margin: 6px 0 0; color: #8a93a5; font-size: 12px; text-align: right; }
      .error { margin: 0; padding: 8px 10px; border-radius: 8px; background: #fdecec; border: 1px solid #f2b8b8; }
      .status { margin: 0; color: #374151; }
      .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; }
      .actions:empty { display: none; }
      .ghost { border: 1px solid #c4ccdb; border-radius: 8px; padding: 6px 10px; background: #fff; color: #1d2633; font-size: 13px; }
    `;
  }
})();
