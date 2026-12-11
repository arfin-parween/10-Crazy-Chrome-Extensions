// Mom Mode content script: draws Mummy, dims the page, handles the buttons.
// The background decides *when*; this file only shows what the state says.
(() => {
  const DODGES = 4; // the level-3 snooze button runs away this many times
  const TOAST_MS = 3200;

  // Re-injected after an update? Clear out the old Mummy first.
  const old = document.getElementById("mom-mode");
  if (old) old.remove();

  let state = null;
  let lastView = null;
  let toastUntil = 0;
  let dodges = 0;

  // ---------- DOM helpers (no innerHTML: some sites enforce Trusted Types) ----------
  const SVG_NS = "http://www.w3.org/2000/svg";
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else el.setAttribute(k, v);
    }
    el.append(...children);
    return el;
  }
  function s(tag, attrs = {}, ...children) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  }

  // ---------- Mummy (original SVG drawing) ----------
  const SKIN = "#e0a370";
  const HAIR = "#2b1d16";
  const line = (d, w = 3.5) => s("path", { d, stroke: HAIR, "stroke-width": w, fill: "none", "stroke-linecap": "round" });

  function drawMom() {
    return s("svg", { viewBox: "0 0 200 240", class: "mom", "aria-hidden": "true" },
      // saree and pallu
      s("path", { d: "M18 240 C24 186 60 164 100 164 C140 164 176 186 182 240 Z", fill: "#e0457b" }),
      s("path", { d: "M58 170 L152 240 L126 240 L46 180 Z", fill: "#f6b93b" }),
      s("rect", { x: 88, y: 138, width: 24, height: 32, fill: SKIN }),
      // hair, bun, ears, earrings
      s("circle", { cx: 100, cy: 90, r: 62, fill: HAIR }),
      s("circle", { cx: 100, cy: 26, r: 22, fill: HAIR }),
      s("circle", { cx: 50, cy: 104, r: 9, fill: SKIN }),
      s("circle", { cx: 150, cy: 104, r: 9, fill: SKIN }),
      s("circle", { cx: 50, cy: 118, r: 4, fill: "#f6b93b" }),
      s("circle", { cx: 150, cy: 118, r: 4, fill: "#f6b93b" }),
      // face, front hair with parting, sindoor, bindi
      s("ellipse", { cx: 100, cy: 100, rx: 50, ry: 56, fill: SKIN }),
      s("path", { d: "M50 92 C52 50 80 38 100 40 C120 38 148 50 150 92 C140 70 118 58 100 62 C82 58 60 70 50 92 Z", fill: HAIR }),
      s("path", { d: "M100 41 L100 61", stroke: "#d62828", "stroke-width": 3 }),
      s("circle", { cx: 100, cy: 78, r: 4.5, fill: "#d62828" }),
      // faces: only one is visible at a time
      s("g", { class: "face happy" },
        line("M70 88 q10 -5 20 0", 3), line("M110 88 q10 -5 20 0", 3),
        line("M72 101 q8 -8 16 0"), line("M112 101 q8 -8 16 0"),
        line("M84 126 q16 14 32 0")),
      s("g", { class: "face stern" },
        line("M68 86 L90 92"), line("M132 86 L110 92"),
        s("circle", { cx: 80, cy: 101, r: 4.5, fill: HAIR }), s("circle", { cx: 120, cy: 101, r: 4.5, fill: HAIR }),
        line("M88 132 L112 132")),
      s("g", { class: "face angry" },
        line("M64 80 L92 95", 4.5), line("M136 80 L108 95", 4.5),
        s("circle", { cx: 80, cy: 103, r: 4, fill: HAIR }), s("circle", { cx: 120, cy: 103, r: 4, fill: HAIR }),
        s("ellipse", { cx: 70, cy: 120, rx: 9, ry: 5, fill: "rgba(214,40,40,.4)" }),
        s("ellipse", { cx: 130, cy: 120, rx: 9, ry: 5, fill: "rgba(214,40,40,.4)" }),
        s("ellipse", { cx: 100, cy: 134, rx: 12, ry: 9, fill: "#7a1f1f" })),
      s("g", { class: "face calm" },
        line("M70 88 q10 -5 20 0", 3), line("M110 88 q10 -5 20 0", 3),
        line("M72 100 q8 6 16 0"), line("M112 100 q8 6 16 0"),
        line("M86 126 q14 10 28 0")),
      // the chappal, raised (level 3 only)
      s("g", { class: "chappal-arm" },
        s("path", { d: "M160 196 L182 132", stroke: SKIN, "stroke-width": 16, "stroke-linecap": "round" }),
        s("g", { class: "chappal", transform: "translate(186 88) rotate(-16)" },
          // sole: wide at the toes, narrow at the heel
          s("path", { d: "M0 -42 C15 -42 19 -29 18 -13 C17 5 12 24 11 33 C10 42 -10 42 -11 33 C-12 24 -17 5 -18 -13 C-19 -29 -15 -42 0 -42 Z",
            fill: "#3a86ff", stroke: "#1f5fbf", "stroke-width": 2 }),
          // the classic V strap and toe post
          s("path", { d: "M-16 -12 L0 -26 L16 -12", stroke: "#ffbe0b", "stroke-width": 5.5, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" }),
          s("circle", { cx: 0, cy: -27, r: 3.5, fill: "#ffbe0b" })),
        s("circle", { cx: 183, cy: 128, r: 10, fill: SKIN }))
    );
  }

  // ---------- overlay shell ----------
  const host = h("div", { id: "mom-mode" });
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
  const root = host.attachShadow({ mode: "open" });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS());
    root.adoptedStyleSheets = [sheet];
  } catch (_) {
    root.append(h("style", { text: CSS() }));
  }

  const dim = h("div", { class: "dim" });
  const momWrap = h("div", { class: "mom-wrap" }, drawMom());
  const lineEl = h("p", { class: "line", "aria-live": "assertive" });
  const timerEl = h("p", { class: "timer" });
  const snoozeBtn = h("button", { class: "snooze", type: "button" });
  const restBtn = h("button", { class: "rest", type: "button" });
  const urgentBtn = h("button", { class: "urgent", type: "button", text: "Kaam urgent hai 😬" });
  const buttons = h("div", { class: "buttons" }, snoozeBtn, restBtn, urgentBtn);
  const bubble = h("div", { class: "bubble", role: "dialog", "aria-label": "Mummy" }, h("p", { class: "who", text: "Mummy" }), lineEl, timerEl, buttons);
  const stage = h("div", { class: "stage" }, momWrap, bubble);
  const scene = h("div", { class: "scene" }, dim, stage);
  root.append(scene);

  function mount() {
    if (!host.isConnected) document.documentElement.appendChild(host);
  }

  snoozeBtn.addEventListener("click", () => send("mom-snooze"));
  restBtn.addEventListener("click", () => send("mom-break"));
  urgentBtn.addEventListener("click", () => send("mom-urgent"));
  function send(type) {
    try {
      chrome.runtime.sendMessage({ type });
    } catch (_) {
      // extension reloaded; this old content script is orphaned
    }
  }

  // Level 3: "5 min aur" runs away from the mouse a few times.
  stage.addEventListener("pointermove", (e) => {
    if (!scene.classList.contains("level-3") || dodges >= DODGES) return;
    const r = snoozeBtn.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) > 80) return;
    dodges++;
    const x = Math.round((Math.random() - 0.5) * 320);
    const y = Math.round(-30 - Math.random() * 90);
    snoozeBtn.style.transform = `translate(${x}px, ${y}px) rotate(${Math.round((Math.random() - 0.5) * 30)}deg)`;
    if (dodges >= DODGES) {
      snoozeBtn.style.transform = "";
      snoozeBtn.textContent = MOM_BUTTONS.lastChance;
    }
  });

  // ---------- blocking the page while she's talking ----------
  const block = (e) => {
    if (!scene.classList.contains("blocking")) return;
    if (e.composedPath().includes(host)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  ["wheel", "touchmove", "keydown"].forEach((t) => window.addEventListener(t, block, { capture: true, passive: false }));

  function pauseMedia() {
    document.querySelectorAll("video, audio").forEach((m) => !m.paused && m.pause());
  }

  // ---------- rendering ----------
  const fmt = (ms) => {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    const h_ = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const ss = String(sec % 60).padStart(2, "0");
    return h_ ? `${h_}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  };

  function setScene(classes) {
    scene.className = "scene " + classes;
  }

  function render() {
    const now = Date.now();
    let view = document.visibilityState === "visible" ? MomState.view(state, now) : null;
    if (!view && state && state.say && state.say.kind === "snooze" && (lastView === "nag" || lastView === "break")) {
      toastUntil = now + TOAST_MS; // she answers your snooze, then walks off
    }
    if (!view && now < toastUntil) view = "toast";
    if (view !== "nag") dodges = 0;

    if (!view) {
      if (lastView) {
        setScene("leaving");
        setTimeout(() => !lastView && host.remove(), 600);
      }
      lastView = null;
      if (window.__MOM_TEST__) window.__mom.view = null;
      return;
    }

    if (!lastView) {
      // Start off-screen and let the browser paint that, so she slides in.
      setScene("");
      mount();
      void stage.offsetWidth;
    }
    mount();
    const say = state.say || { text: "", night: false };
    const night = !!say.night;
    lineEl.textContent = say.text;
    snoozeBtn.hidden = restBtn.hidden = urgentBtn.hidden = true;
    timerEl.hidden = true;

    if (view === "nag") {
      const lvl = state.level;
      setScene(`showing blocking level-${lvl} ${night ? "night" : "day"}`);
      if (lastView !== "nag") {
        snoozeBtn.style.transform = "";
        dodges = 0;
        pauseMedia();
      }
      snoozeBtn.hidden = restBtn.hidden = false;
      if (dodges < DODGES) snoozeBtn.textContent = MOM_BUTTONS[night ? "night" : "day"].snooze;
      restBtn.textContent = MOM_BUTTONS[night ? "night" : "day"].rest;
    } else if (view === "break") {
      setScene(`showing blocking on-break ${night ? "night" : "day"}`);
      pauseMedia();
      timerEl.hidden = false;
      timerEl.textContent = night
        ? `🌙 Lights out until 6:00 · ${fmt(state.breakUntil - now)}`
        : `☕ Break: ${fmt(state.breakUntil - now)} left`;
      urgentBtn.hidden = false;
    } else {
      setScene(`showing toast ${night ? "night" : "day"}`);
    }
    lastView = view;
    if (window.__MOM_TEST__) window.__mom.view = view;
  }

  // Countdown, break ending, toast ending, and re-attaching if a page script
  // (or someone in DevTools) removes her.
  setInterval(() => {
    if (lastView === "break" || lastView === "toast" || (state && state.breakUntil)) render();
    if (lastView && !host.isConnected) mount();
    if (lastView === "break") pauseMedia();
  }, 1000);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.mom) {
      state = changes.mom.newValue;
      render();
    }
  });
  document.addEventListener("visibilitychange", render);

  if (window.__MOM_TEST__) window.__mom = { view: null };
  chrome.storage.local.get("mom", ({ mom }) => {
    state = mom || null;
    render();
  });

  function CSS() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      .scene { position: fixed; inset: 0; font: 16px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d1d1f; }
      .dim { position: fixed; inset: 0; background: #0b0d14; opacity: 0; transition: opacity 2.5s ease; pointer-events: none; }
      .blocking .dim { pointer-events: auto; }
      .level-1 .dim { opacity: .45; }
      .level-2 .dim { opacity: .68; }
      .level-3 .dim { opacity: .88; }
      .on-break .dim { opacity: .9; }
      .night .dim { background: #050816; }
      .toast .dim { opacity: .2; }

      .stage { position: fixed; left: 50%; bottom: 0; display: flex; align-items: flex-end; gap: 4px;
        width: min(720px, 100vw); transform: translate(-50%, 110%); transition: transform .7s cubic-bezier(.2, 1.3, .4, 1);
        pointer-events: auto; }
      .showing .stage { transform: translate(-50%, 0); }
      .leaving .stage { transform: translate(-50%, 110%); transition-duration: .5s; }
      .leaving .dim { opacity: 0; transition-duration: .5s; }
      .level-3 .stage { animation: shake .45s 3 .7s; }
      @keyframes shake { 0%, 100% { margin-left: 0 } 25% { margin-left: -8px } 75% { margin-left: 8px } }

      .mom-wrap { flex: none; width: 210px; margin-bottom: -6px; }
      .mom { display: block; width: 100%; height: auto; overflow: visible; filter: drop-shadow(0 10px 30px rgba(0,0,0,.35)); }
      .face, .chappal-arm { display: none; }
      .level-1 .face.happy, .toast .face.stern, .level-2 .face.stern, .level-3 .face.angry, .on-break .face.calm { display: inline; }
      .level-3 .chappal-arm { display: inline; }
      .chappal { animation: wave .5s ease-in-out infinite alternate; transform-box: fill-box; transform-origin: 50% 100%; }
      @keyframes wave { from { rotate: -14deg } to { rotate: 16deg } }

      .bubble { position: relative; flex: 1; margin: 0 12px 120px 0; padding: 16px 18px 14px; background: #fff; border-radius: 18px;
        box-shadow: 0 14px 40px rgba(0,0,0,.35); }
      .bubble::before { content: ""; position: absolute; left: -14px; bottom: 28px; border: 10px solid transparent;
        border-right: 16px solid #fff; border-left: 0; }
      .who { margin: 0 0 4px; font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #e0457b; }
      .line { margin: 0; font-size: 21px; font-weight: 700; line-height: 1.3; }
      .level-3 .line { color: #b3261e; font-size: 23px; }
      .timer { margin: 10px 0 0; font-size: 18px; font-weight: 700; color: #6b4e16; }
      .night .timer { color: #3b3f8f; }
      .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
      .buttons:not(:has(button:not([hidden]))) { display: none; }
      button { font: inherit; font-size: 15px; cursor: pointer; border-radius: 10px; padding: 9px 14px; transition: transform .25s ease; }
      .snooze { background: #fff; border: 1.5px solid #d6d7de; color: #1d1d1f; }
      .snooze:hover { border-color: #1d1d1f; }
      .rest { background: #1f9d55; border: 1.5px solid #1f9d55; color: #fff; font-weight: 600; }
      .rest:hover { background: #17834a; }
      .urgent { background: transparent; border: 0; padding: 4px 0; color: #6b6b70; text-decoration: underline; font-size: 13px; }

      @media (max-width: 560px) {
        .mom-wrap { width: 130px; }
        .bubble { margin-bottom: 70px; }
        .line { font-size: 17px; }
      }
    `;
  }
})();
