// Plays a scenario with fake mouse events and writes what happened into
// <pre id="cp-results"> for test/run.mjs. With #shot=..., it just sets the
// scene for a screenshot.
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const move = (x, y) => document.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
  const cp = () => window.__cp;
  const petNow = () => ({ ...cp().pet });
  const dist = (p, x, y) => Math.round(Math.hypot(p.x - x, p.y - y));
  const shadow = () => cp().host.shadowRoot;
  const visible = (sel) => {
    const el = shadow().querySelector(sel);
    return !!el && getComputedStyle(el).display !== "none";
  };
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => r.errors.push(String(e.reason)));

  // Keep "moving" the mouse at one spot, like a hand resting on it.
  async function holdAt(x, y, ms) {
    for (let t = 0; t < ms; t += 250) {
      move(x, y);
      await sleep(250);
    }
  }

  const scenarios = {
    async follow() {
      await sleep(200);
      r.start = petNow();
      r.startMode = r.start.mode;
      move(600, 300);
      await sleep(500);
      const p1 = petNow();
      r.walkMode = p1.mode;
      r.walkClass = cp().petEl.className;
      r.movedRight = p1.x > r.start.x;
      r.movedUp = p1.y < r.start.y;
      r.facingRight = p1.facing === 1;
      r.flipped = shadow().querySelector(".flip").style.transform;
      r.legsAnimated = getComputedStyle(shadow().querySelector(".leg-a")).animationName;
      r.speed = Math.round(Math.hypot(p1.x - r.start.x, p1.y - r.start.y) / 0.5);
      await holdAt(600, 300, 3500);
      const p2 = petNow();
      r.arrivedMode = p2.mode;
      r.arrivedDist = dist(p2, 600, 300);
      move(604, 302); // a tiny wiggle
      await sleep(300);
      r.afterWiggle = petNow().mode;
      move(200, 300);
      await sleep(300);
      r.facingLeft = petNow().facing === -1;
      r.unflipped = shadow().querySelector(".flip").style.transform;
      cp().flush();
      r.sent = chrome.__log.sent;
    },

    async sleepy() {
      await sleep(200);
      await holdAt(400, 300, 3000);
      r.before = petNow().mode;
      await sleep(15500); // sleepAfter=15 in the hash; the last move was 250 ms ago
      r.asleep = petNow().mode;
      r.zzz = visible(".zzz");
      r.eyesOpenShown = visible(".eyes-open");
      r.eyesShutShown = visible(".eyes-shut");
      r.naps = cp().pending.naps;
      move(500, 300);
      await sleep(100);
      r.waking = petNow().mode;
      r.stillThere = Math.round(petNow().x);
      await sleep(1200);
      r.after = petNow().mode;
      r.movedAfterWake = Math.round(petNow().x) !== r.stillThere;
    },

    async poke() {
      await sleep(200);
      await holdAt(400, 300, 3000);
      cp().petEl.click();
      await sleep(100);
      r.mode = petNow().mode;
      r.hearts = shadow().querySelectorAll(".hearts span").length;
      r.happyMouth = visible(".mouth-happy");
      r.pets = cp().pending.pets;
      await sleep(1600);
      r.after = petNow().mode;
      r.heartsAfter = shadow().querySelectorAll(".hearts span").length;
      r.clickReachedPage = window.__pageClicks || 0;
    },

    async settings() {
      await sleep(200);
      r.kind = cp().petEl.dataset.kind;
      r.width = cp().petEl.style.width;
      await chrome.storage.sync.set({ cpSettings: { enabled: false } });
      await sleep(100);
      r.goneWhenOff = !document.getElementById("cursor-pet");
      await chrome.storage.sync.set({ cpSettings: { enabled: true, pet: "bhoot", size: "large" } });
      await sleep(100);
      r.backWhenOn = !!document.getElementById("cursor-pet");
      r.kind2 = cp().petEl.dataset.kind;
      r.width2 = cp().petEl.style.width;
      await chrome.storage.sync.set({ cpSettings: { pet: "bhoot", pausedSites: ["local files"] } });
      await sleep(100);
      r.goneWhenPaused = !document.getElementById("cursor-pet");
    },

    async paused() {
      await sleep(300);
      r.gone = !document.getElementById("cursor-pet");
    },

    async edges() {
      await sleep(200);
      await holdAt(2, 2, 4000);
      const p = petNow();
      r.x = Math.round(p.x);
      r.y = Math.round(p.y);
      // Off it goes after the mouse, then the mouse leaves the window mid-walk.
      move(900, 600);
      await sleep(150);
      r.walkingBeforeLeave = petNow().mode;
      document.dispatchEvent(new MouseEvent("mouseout", { relatedTarget: null, bubbles: true }));
      await sleep(50);
      const left = petNow();
      await sleep(300);
      r.leftWindow = petNow().mode;
      r.stayedPut = Math.round(petNow().x) === Math.round(left.x);
    },

    async strict() {
      await sleep(300);
      move(500, 300);
      await sleep(600);
      r.present = !!document.getElementById("cursor-pet");
      r.mode = petNow().mode;
      r.hasArt = !!shadow().querySelector("svg .eyes-open");
      r.styled = getComputedStyle(cp().petEl).position;
    }
  };

  // Screenshot scenes. A screenshot has no mouse pointer, so draw one where
  // the fake mouse is. CSS animations don't run in virtual time, so each one
  // is frozen at a moment where you can see it (hearts mid-air, etc).
  let pointer;
  function showPointer(x, y) {
    if (!pointer) {
      const ns = "http://www.w3.org/2000/svg";
      pointer = document.createElementNS(ns, "svg");
      pointer.setAttribute("viewBox", "0 0 24 24");
      pointer.setAttribute("style", "position:fixed;width:26px;height:26px;z-index:2147483647;pointer-events:none");
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", "M3 2 V20 L8 15 L11.5 22 L14.5 20.5 L11 14 H17 Z");
      path.setAttribute("fill", "#fff");
      path.setAttribute("stroke", "#111");
      path.setAttribute("stroke-width", "1.5");
      path.setAttribute("stroke-linejoin", "round");
      pointer.append(path);
      document.body.append(pointer);
    }
    pointer.style.left = x - 3 + "px";
    pointer.style.top = y - 2 + "px";
  }
  const at = { "cp-step": 200, "cp-bob": 140, "cp-hop": 200, "cp-heart": 160, "cp-breathe": 1300, "cp-float": 800 };
  function freeze() {
    let z = 0;
    for (const a of shadow().getAnimations({ subtree: true })) {
      const delay = a.effect.getTiming().delay || 0;
      a.pause();
      if (a.animationName === "cp-z") a.currentTime = delay + [500, 1100, 1700][z++ % 3];
      else a.currentTime = delay + (at[a.animationName] || 0);
    }
  }
  const shotMove = (x, y) => (move(x, y), showPointer(x, y));
  const shots = {
    async walk() { await sleep(200); shotMove(700, 470); await sleep(1100); freeze(); },
    async happy() {
      for (let t = 0; t < 4000; t += 250) { shotMove(520, 500); await sleep(250); }
      cp().petEl.click();
      await sleep(100);
      freeze();
    },
    async sleep() {
      for (let t = 0; t < 4000; t += 250) { shotMove(520, 500); await sleep(250); }
      await sleep(16000); // sleepAfter=15 in the hash
      freeze();
    }
  };

  (async () => {
    if (q.get("shot")) return shots[q.get("shot")]();
    const run = scenarios[q.get("run")];
    if (!run) return;
    try {
      await run();
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "cp-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  })();
})();
