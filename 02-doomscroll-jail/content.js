// Doomscroll Jail content script: counts scroll time on jail sites and locks
// the page behind bars when the daily budget runs out.
(() => {
  const TICK_SECONDS = 5; // report time to the background every 5 s
  const WRONG_COOLDOWN = 15; // seconds to wait after a wrong answer
  const WARN_AT = 60; // show the countdown pill in the last minute
  const RECENT_KEEP = 20; // don't repeat the last 20 bank questions

  let settings = djSettings();
  let jail = null;
  let site = null;
  let pendingSeconds = 0;

  // ---------- UI shell (shadow DOM so the site's CSS can't touch it) ----------
  const host = document.createElement("div");
  host.id = "doomscroll-jail";
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
  const root = host.attachShadow({ mode: "open" });

  // Build DOM with createElement, never innerHTML: YouTube enforces Trusted
  // Types, which makes innerHTML throw even inside extensions.
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "hidden") el.hidden = v;
      else el.setAttribute(k, v);
    }
    el.append(...children);
    return el;
  }

  // A constructed stylesheet isn't blocked by strict style-src CSP rules the
  // way an inline <style> tag can be.
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS());
    root.adoptedStyleSheets = [sheet];
  } catch (_) {
    root.append(h("style", { text: CSS() }));
  }

  root.append(
    h("div", { class: "pill", hidden: true }),
    h("div", { class: "jail", hidden: true, role: "dialog", "aria-modal": "true", "aria-labelledby": "dj-title" },
      h("div", { class: "bars" }),
      h("div", { class: "cell" },
        h("p", { class: "badge", text: "⛓ DOOMSCROLL JAIL" }),
        h("h1", { id: "dj-title", text: "Your scroll time is up." }),
        h("p", { class: "why" }),
        h("div", { class: "progress" }),
        h("div", { class: "card" },
          h("p", { class: "tag" }),
          h("p", { class: "q" }),
          h("pre", { class: "code", hidden: true }),
          h("div", { class: "answers" }),
          h("div", { class: "feedback", hidden: true })
        ),
        h("div", { class: "foot" },
          h("button", { class: "leave", type: "button", text: "Close this tab and touch grass 🌱" }),
          h("p", { class: "stats" })
        )
      )
    )
  );
  const $ = (sel) => root.querySelector(sel);
  const pill = $(".pill");
  const jailEl = $(".jail");

  function mount() {
    if (!host.isConnected) document.documentElement.appendChild(host);
  }

  // ---------- question flow ----------
  let question = null;
  let busy = false; // showing feedback or cooling down

  async function nextQuestion() {
    const { djRecent = [] } = await chrome.storage.local.get("djRecent");
    question = djPickQuestion(settings.topics, djRecent);
    if (!question) question = djPickQuestion({ coding: true, stats: true }, djRecent);
    chrome.storage.local.set({ djRecent: [question.id, ...djRecent].slice(0, RECENT_KEEP) });
    busy = false;
    if (window.__DJ_TEST__) window.__dj.question = question;
    renderQuestion();
  }

  function renderQuestion() {
    $(".tag").textContent = question.label;
    $(".q").textContent = question.q;
    const code = $(".code");
    code.hidden = !question.code;
    code.textContent = question.code || "";
    const answers = $(".answers");
    answers.replaceChildren();
    $(".feedback").hidden = true;

    if (question.type === "choice") {
      question.options.forEach((text, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "option";
        b.textContent = text;
        b.addEventListener("click", () => submit(i, b));
        answers.appendChild(b);
      });
    } else {
      const form = h("form", { class: "numeric" },
        h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "Your answer", "aria-label": "Your answer" }),
        h("button", { type: "submit", class: "primary", text: "Submit bail" })
      );
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = form.querySelector("input");
        if (input.value.trim()) submit(input.value, null);
      });
      answers.appendChild(form);
    }
    const first = answers.querySelector("input, button");
    if (first) setTimeout(() => first.focus(), 0);
  }

  function submit(value, button) {
    if (busy || !question) return;
    busy = true;
    const correct = djCheckAnswer(question, value);
    root.querySelectorAll(".answers button, .answers input").forEach((el) => (el.disabled = true));
    if (button) button.classList.add(correct ? "right" : "wrong");
    if (question.type === "choice" && !correct) {
      root.querySelectorAll(".option")[question.answer].classList.add("right");
    }

    const fb = $(".feedback");
    fb.hidden = false;
    fb.className = "feedback " + (correct ? "good" : "bad");
    const head = document.createElement("b");
    const body = document.createElement("span");
    body.textContent = " " + question.explain;
    fb.replaceChildren(head, body);

    chrome.runtime.sendMessage({ type: "dj-answer", correct });

    if (correct) {
      head.textContent = "Sahi jawab! ✅";
      setTimeout(() => {
        if (jail && jail.locked) nextQuestion(); // more questions to go
      }, 1600);
      return;
    }
    head.textContent = `Galat! The answer is ${djAnswerText(question)}.`;
    const wait = document.createElement("p");
    wait.className = "wait";
    fb.appendChild(wait);
    let left = WRONG_COOLDOWN;
    wait.textContent = `Next question in ${left}s…`;
    const timer = setInterval(() => {
      wait.textContent = `Next question in ${--left}s…`;
      if (left <= 0) {
        clearInterval(timer);
        if (jail && jail.locked) nextQuestion();
      }
    }, 1000);
  }

  $(".leave").addEventListener("click", () => chrome.runtime.sendMessage({ type: "dj-close-tab" }));

  // ---------- locking the page ----------
  const savedOverflow = { html: null, body: null };
  const mutedByUs = new Set();

  function freezePage() {
    const html = document.documentElement;
    const body = document.body;
    if (savedOverflow.html === null) {
      savedOverflow.html = html.style.overflow;
      savedOverflow.body = body ? body.style.overflow : "";
    }
    html.style.setProperty("overflow", "hidden", "important");
    if (body) body.style.setProperty("overflow", "hidden", "important");
    // Sites autoplay the next reel, so keep pausing every second.
    document.querySelectorAll("video, audio").forEach((m) => {
      if (!m.paused) m.pause();
      if (!m.muted) {
        m.muted = true;
        mutedByUs.add(m);
      }
    });
  }

  function unfreezePage() {
    if (savedOverflow.html === null) return;
    document.documentElement.style.overflow = savedOverflow.html;
    if (document.body) document.body.style.overflow = savedOverflow.body;
    savedOverflow.html = savedOverflow.body = null;
    mutedByUs.forEach((m) => (m.muted = false));
    mutedByUs.clear();
  }

  // Swallow scrolling and keyboard shortcuts (arrow keys = next Short)
  // unless they happen inside the jail itself.
  const block = (e) => {
    if (jailEl.hidden) return;
    if (e.composedPath().includes(host)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  ["wheel", "touchmove", "keydown"].forEach((t) =>
    window.addEventListener(t, block, { capture: true, passive: false })
  );

  function showJail() {
    mount();
    const firstShow = jailEl.hidden;
    jailEl.hidden = false;
    pill.hidden = true;
    host.style.pointerEvents = "auto";
    freezePage();
    renderFrame();
    if (firstShow || !question) nextQuestion();
  }

  function hideJail(bailPaid) {
    if (jailEl.hidden) return;
    jailEl.hidden = true;
    host.style.pointerEvents = "none";
    question = null;
    unfreezePage();
    if (bailPaid) flashPill(`🔓 Bail paid. ${settings.limitMinutes} fresh minutes. Use them wisely.`);
  }

  function renderFrame() {
    $(".why").textContent =
      `You've used your ${settings.limitMinutes}-minute scroll budget for today. ` +
      `${site ? site.name : "This page"} is locked until you pay bail.`;
    const needed = jail.questionsNeeded || 1;
    const solved = jail.questionsSolved || 0;
    const sentence = jail.lockCount > 1 ? `Sentence #${jail.lockCount}. ` : "";
    $(".progress").replaceChildren(
      h("span", { text: `${sentence}Bail: answer ${needed} question${needed > 1 ? "s" : ""} correctly` }),
      h("span", { class: "dots" }, ...Array.from({ length: needed }, (_, i) => h("i", { class: i < solved ? "done" : "" })))
    );
    $(".stats").textContent =
      `Today: ${jail.bailsToday} bail${jail.bailsToday === 1 ? "" : "s"} paid · ${jail.wrongToday} wrong answer${jail.wrongToday === 1 ? "" : "s"}`;
  }

  // ---------- countdown pill ----------
  let flashUntil = 0;
  function flashPill(text) {
    mount();
    pill.textContent = text;
    pill.hidden = false;
    pill.classList.add("flash");
    flashUntil = Date.now() + 4000;
  }

  function updatePill() {
    if (Date.now() < flashUntil) return;
    pill.classList.remove("flash");
    const left = settings.limitMinutes * 60 - jail.usedSeconds;
    if (left > WARN_AT) {
      pill.hidden = true;
      return;
    }
    mount();
    pill.hidden = false;
    const s = Math.max(0, left);
    pill.textContent = `⛓ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} until jail`;
  }

  // ---------- main loop ----------
  function counting() {
    return document.visibilityState === "visible" && document.hasFocus();
  }

  function loop() {
    site = djSiteFor(location.href, settings); // YouTube changes URL without reloading
    if (!site || !jail) {
      hideJail(false); // left Shorts for the YouTube home page, say
      pill.hidden = true;
      pendingSeconds = 0;
      return;
    }
    if (jail.locked) {
      showJail();
      return;
    }
    hideJail(true);
    if (counting()) {
      pendingSeconds++;
      // Count locally too, so the pill ticks every second between reports.
      jail = { ...jail, usedSeconds: jail.usedSeconds + 1 };
      if (pendingSeconds >= TICK_SECONDS) {
        chrome.runtime.sendMessage({ type: "dj-tick", seconds: pendingSeconds });
        pendingSeconds = 0;
      }
    }
    updatePill();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.jail && changes.jail.newValue) {
      jail = changes.jail.newValue;
      if (jail.locked && site) showJail();
      else if (!jail.locked) hideJail(true);
    }
    if (area === "sync" && changes.settings) settings = djSettings(changes.settings.newValue);
  });

  if (window.__DJ_TEST__) window.__dj = { question: null };

  chrome.storage.sync.get("settings", ({ settings: s }) => {
    settings = djSettings(s);
    chrome.runtime.sendMessage({ type: "dj-get" }, (state) => {
      jail = state || null;
      loop();
      setInterval(loop, 1000);
    });
  });

  function CSS() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      .jail { position: fixed; inset: 0; display: grid; place-items: center; overflow: auto;
        background: rgba(12, 14, 20, 0.88); backdrop-filter: blur(6px);
        font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f1f1f4;
        animation: drop .35s ease-out; }
      .bars { position: fixed; inset: 0; pointer-events: none;
        background: repeating-linear-gradient(90deg, transparent 0 70px,
          #3b3f4a 70px 78px, #8a8f9c 78px 80px, #3b3f4a 80px 86px, transparent 86px 140px); opacity: .55;
        animation: slam .5s cubic-bezier(.2, 1.4, .4, 1); }
      @keyframes slam { from { transform: translateY(-100%); } to { transform: translateY(0); } }
      @keyframes drop { from { opacity: 0; } to { opacity: 1; } }
      .cell { position: relative; width: min(560px, calc(100vw - 32px)); margin: 32px 0; padding: 28px 28px 22px;
        background: #1b1e26; border: 1px solid #343846; border-radius: 16px; box-shadow: 0 30px 80px rgba(0,0,0,.5); }
      .badge { margin: 0 0 6px; font-weight: 800; letter-spacing: .12em; font-size: 12px; color: #ff6b5b; }
      h1 { margin: 0 0 6px; font-size: 26px; line-height: 1.2; }
      .why { margin: 0 0 16px; color: #b5b8c3; }
      .progress { display: flex; justify-content: space-between; align-items: center; gap: 12px;
        padding: 10px 14px; border-radius: 10px; background: #262a35; font-weight: 600; margin-bottom: 16px; }
      .dots { display: flex; gap: 6px; }
      .dots i { width: 12px; height: 12px; border-radius: 50%; border: 2px solid #ff6b5b; }
      .dots i.done { background: #3ddc84; border-color: #3ddc84; }
      .card { padding: 18px; border-radius: 12px; background: #f7f7f9; color: #1d1d1f; }
      .tag { display: inline-block; margin: 0 0 8px; padding: 2px 10px; border-radius: 20px;
        background: #ffe2dd; color: #b3261e; font-size: 12px; font-weight: 700; }
      .q { margin: 0 0 10px; font-size: 17px; font-weight: 600; }
      .code { margin: 0 0 12px; padding: 12px 14px; border-radius: 8px; background: #1e1e2a; color: #e8e8f0;
        font: 14px/1.5 ui-monospace, "Cascadia Code", Consolas, monospace; white-space: pre-wrap; overflow-x: auto; }
      .answers { display: grid; gap: 8px; }
      button { font: inherit; cursor: pointer; }
      .option { text-align: left; padding: 10px 14px; border-radius: 8px; border: 1.5px solid #d6d7de; background: #fff; color: #1d1d1f;
        font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 14px; }
      .option:hover:not(:disabled) { border-color: #1d1d1f; }
      .option:disabled { cursor: default; opacity: .75; }
      .option.right { border-color: #1f9d55; background: #e3f6ea; opacity: 1; }
      .option.wrong { border-color: #d93025; background: #fde7e5; opacity: 1; }
      .numeric { display: flex; gap: 8px; }
      .numeric input { flex: 1; min-width: 0; padding: 10px 12px; border-radius: 8px; border: 1.5px solid #d6d7de; font: inherit; font-size: 16px; color: #1d1d1f; background: #fff; }
      .numeric input:focus { outline: 2px solid #ff6b5b; outline-offset: 1px; }
      .primary { padding: 10px 16px; border: 0; border-radius: 8px; background: #1d1d1f; color: #fff; font-weight: 600; }
      .primary:disabled { opacity: .5; cursor: default; }
      .feedback { margin-top: 12px; padding: 10px 12px; border-radius: 8px; font-size: 14px; }
      .feedback.good { background: #e3f6ea; color: #14532d; }
      .feedback.bad { background: #fde7e5; color: #7f1d1d; }
      .wait { margin: 6px 0 0; font-weight: 600; }
      .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 16px; }
      .leave { padding: 8px 12px; border-radius: 8px; border: 1px solid #3a3f4d; background: transparent; color: #c9ccd6; }
      .leave:hover { background: #262a35; }
      .stats { margin: 0; font-size: 12px; color: #8b8f9c; }
      .pill { position: fixed; right: 18px; bottom: 18px; pointer-events: auto; padding: 10px 16px; border-radius: 30px;
        background: #1b1e26; color: #fff; font: 600 14px/1.2 system-ui, "Segoe UI", sans-serif;
        box-shadow: 0 8px 24px rgba(0,0,0,.35); border: 2px solid #ff6b5b; }
      .pill.flash { border-color: #3ddc84; }
    `;
  }
})();
