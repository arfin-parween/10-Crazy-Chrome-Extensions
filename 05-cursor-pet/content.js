// Cursor Pet content script: draws the pet and moves it every frame.
// The rules for where it goes and when it naps live in pet-state.js.
(() => {
  const ID = "cursor-pet";
  const STATS_EVERY_MS = 10000;

  // Re-injected after an update? Remove the old pet first.
  const old = document.getElementById(ID);
  if (old) old.remove();
  if (window.__cursorPetStop) window.__cursorPetStop();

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

  // ---------- state ----------
  let settings = PetState.settings();
  let pet = null;
  let drawn = ""; // "billi/medium": what's currently drawn
  let cursor = null;
  let lastActivity = Date.now();
  let poked = false;
  let rafId = 0;
  let lastFrame = 0;
  const pending = { px: 0, naps: 0, pets: 0 };

  // ---------- the pet's little world ----------
  const host = h("div", { id: ID, "aria-hidden": "true" });
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none;";
  const root = host.attachShadow({ mode: "open" });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS());
    root.adoptedStyleSheets = [sheet];
  } catch (_) {
    root.append(h("style", { text: CSS() }));
  }
  const flip = h("div", { class: "flip" });
  const zzz = h("div", { class: "zzz" }, h("span", { text: "z" }), h("span", { text: "z" }), h("span", { text: "Z" }));
  const hearts = h("div", { class: "hearts" });
  const petEl = h("div", { class: "pet sit" }, flip, zzz, hearts);
  root.append(petEl);

  petEl.addEventListener("click", (e) => {
    e.stopPropagation();
    poked = true;
    lastActivity = Date.now();
    pending.pets++;
    for (let i = 0; i < 3; i++) {
      const heart = h("span", { text: "❤" });
      heart.style.left = `${20 + i * 25}%`;
      heart.style.animationDelay = `${i * 120}ms`;
      hearts.append(heart);
      setTimeout(() => heart.remove(), 1400);
    }
  });

  function redraw() {
    const key = `${settings.pet}/${settings.size}`;
    if (key === drawn) return;
    const def = CP_PETS[settings.pet] || CP_PETS.billi;
    const size = PetState.size(settings);
    flip.replaceChildren(def.draw(s));
    petEl.dataset.kind = def.kind;
    petEl.style.width = petEl.style.height = `${size}px`;
    drawn = key;
  }

  const view = () => ({ w: document.documentElement.clientWidth || innerWidth, h: document.documentElement.clientHeight || innerHeight });

  function render() {
    const size = PetState.size(settings);
    petEl.style.transform = `translate(${Math.round(pet.x - size / 2)}px, ${Math.round(pet.y - size / 2)}px)`;
    petEl.className = `pet ${pet.mode}`;
    flip.style.transform = pet.facing === 1 ? "scaleX(-1)" : "";
  }

  function frame(t) {
    const dt = lastFrame ? (t - lastFrame) / 1000 : 0;
    lastFrame = t;
    pet = PetState.step(pet, { now: Date.now(), dt, cursor, lastActivity, poked, view: view() }, settings);
    poked = false;
    if (pet.napped) pending.naps++;
    pending.px += pet.walked;
    pet.walked = 0;
    render();
    rafId = requestAnimationFrame(frame);
  }

  function start() {
    redraw();
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!pet) {
      const v = view();
      const size = PetState.size(settings);
      pet = PetState.create(size, v.h - size, Date.now());
    }
    if (!rafId) {
      lastFrame = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  function stop() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    host.remove();
  }

  // ---------- what the user is doing ----------
  const active = () => (lastActivity = Date.now());
  const onMove = (e) => {
    cursor = { x: e.clientX, y: e.clientY };
    active();
  };
  const onOut = (e) => {
    if (!e.relatedTarget) cursor = null; // the mouse left the window
  };
  addEventListener("mousemove", onMove, { capture: true, passive: true });
  addEventListener("mouseout", onOut, { capture: true, passive: true });
  for (const t of ["keydown", "wheel", "pointerdown", "touchstart"]) addEventListener(t, active, { capture: true, passive: true });

  // Stay out of the way of fullscreen videos.
  const onFullscreen = () => (host.style.display = document.fullscreenElement ? "none" : "");
  document.addEventListener("fullscreenchange", onFullscreen);

  // ---------- stats: sent in batches, the background adds them up ----------
  function flush() {
    if (!pending.px && !pending.naps && !pending.pets) return;
    const msg = { type: "cp-stats", px: Math.round(pending.px), naps: pending.naps, pets: pending.pets };
    pending.px = pending.naps = pending.pets = 0;
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch (_) {
      // extension reloaded; this old content script is orphaned
    }
  }
  const statsTimer = setInterval(flush, STATS_EVERY_MS);
  addEventListener("pagehide", flush);

  // ---------- settings ----------
  function apply(stored) {
    settings = PetState.settings(stored);
    const here = PetState.host(location.href);
    if (settings.enabled && !settings.pausedSites.includes(here)) start();
    else stop();
  }
  chrome.storage.sync.get("cpSettings").then(({ cpSettings }) => apply(cpSettings));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.cpSettings) apply(changes.cpSettings.newValue);
  });

  window.__cursorPetStop = () => {
    stop();
    clearInterval(statsTimer);
    removeEventListener("mousemove", onMove, { capture: true });
    removeEventListener("mouseout", onOut, { capture: true });
    for (const t of ["keydown", "wheel", "pointerdown", "touchstart"]) removeEventListener(t, active, { capture: true });
    document.removeEventListener("fullscreenchange", onFullscreen);
  };
  if (window.__CP_TEST__) {
    window.__cp = { get pet() { return pet; }, get settings() { return settings; }, host, petEl, flush, pending };
  }

  // ---------- styles ----------
  function CSS() {
    return `
      .pet {
        position: absolute; left: 0; top: 0;
        pointer-events: auto; cursor: pointer;
        will-change: transform;
      }
      .flip, .art { display: block; width: 100%; height: 100%; }
      .art { overflow: visible; filter: drop-shadow(0 3px 2px rgba(0,0,0,.25)); transform-origin: 50% 100%; }
      .leg-a, .leg-b, .tail { transform-box: fill-box; }
      .leg-a, .leg-b { transform-origin: 50% 0; }
      .tail { transform-origin: 0% 100%; }
      .eyes-shut, .mouth-happy { display: none; }

      /* walking */
      .walk .art { animation: cp-bob .28s ease-in-out infinite alternate; }
      .walk .leg-a { animation: cp-step .28s ease-in-out infinite alternate; }
      .walk .leg-b { animation: cp-step .28s ease-in-out infinite alternate-reverse; }
      @keyframes cp-bob { to { transform: translateY(-3px); } }
      @keyframes cp-step { from { transform: rotate(-18deg); } to { transform: rotate(18deg); } }

      /* sitting: a slow tail swish */
      .sit .tail { animation: cp-swish 2.4s ease-in-out infinite; }
      @keyframes cp-swish { 50% { transform: rotate(-10deg); } }

      /* sleeping: eyes shut, curled down, zzz */
      .sleep .eyes-open, .wake .eyes-open { display: none; }
      .sleep .eyes-shut, .wake .eyes-shut { display: inline; }
      .sleep .art { transform: scale(1.05, .82); animation: cp-breathe 2.6s ease-in-out infinite; }
      @keyframes cp-breathe { 50% { transform: scale(1.08, .78); } }
      .zzz { position: absolute; right: -2px; top: 18%; display: none; font: 700 14px/1 system-ui, sans-serif; color: #5b6abf; }
      .sleep .zzz { display: block; }
      .zzz span { position: absolute; opacity: 0; animation: cp-z 2.4s linear infinite; }
      .zzz span:nth-child(2) { animation-delay: .8s; font-size: 12px; }
      .zzz span:nth-child(3) { animation-delay: 1.6s; font-size: 17px; }
      @keyframes cp-z { 0% { opacity: 0; transform: translate(0, 0); } 20% { opacity: 1; } 100% { opacity: 0; transform: translate(12px, -26px); } }

      /* waking up: a big stretch */
      .wake .art { animation: cp-stretch .9s ease-out; }
      @keyframes cp-stretch { 0% { transform: scale(1.05, .82); } 50% { transform: scale(1.2, .9); } 100% { transform: none; } }

      /* petted: a hop, a happy mouth, a wag, hearts */
      .happy .mouth { display: none; }
      .happy .mouth-happy { display: inline; }
      .pet.happy .art { animation: cp-hop .4s ease-out 2; }
      .happy .tail { animation: cp-wag .15s ease-in-out infinite alternate; }
      @keyframes cp-hop { 50% { transform: translateY(-12px); } }
      @keyframes cp-wag { from { transform: rotate(-20deg); } to { transform: rotate(20deg); } }
      .hearts { position: absolute; left: 0; right: 0; top: -6px; height: 0; }
      .hearts span { position: absolute; color: #e0457b; font: 16px/1 system-ui, sans-serif; animation: cp-heart 1.2s ease-out forwards; }
      @keyframes cp-heart { from { opacity: 1; transform: translateY(0) scale(.6); } to { opacity: 0; transform: translateY(-34px) scale(1.2); } }

      /* the ghost floats instead of walking */
      [data-kind=ghost] .art { animation: cp-float 1.6s ease-in-out infinite alternate; }
      [data-kind=ghost].walk .art { animation: cp-float .5s ease-in-out infinite alternate; }
      [data-kind=ghost].sleep .art { animation: cp-breathe 2.6s ease-in-out infinite; transform: scale(1.05, .82); }
      @keyframes cp-float { from { transform: translateY(0); } to { transform: translateY(-6px); } }

      @media (prefers-reduced-motion: reduce) {
        .art, .leg-a, .leg-b, .tail, .zzz span, .hearts span { animation: none !important; }
        .zzz span { opacity: 1; position: static; }
      }
    `;
  }
})();
