// Plays one scenario against the real content script and writes what it saw
// into <pre id="mom-results"> for test/run.mjs to read.
(() => {
  const scenario = new URLSearchParams(location.hash.slice(1)).get("scenario");
  if (!scenario) return;

  // Spy on the video before the content script first renders.
  const video = document.getElementById("player");
  window.__pauses = 0;
  if (video) {
    Object.defineProperty(video, "paused", { get: () => false });
    video.pause = () => window.__pauses++;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = {};
  const host = () => document.getElementById("mom-mode");
  const root = () => host() && host().shadowRoot;
  const q = (sel) => root() && root().querySelector(sel);
  const visible = (sel) => !!q(sel) && !q(sel).hidden && getComputedStyle(q(sel)).display !== "none";
  const sent = (type) => window.__sent.some((m) => m.type === type);
  // The target dim level, not a frame in the middle of the 2.5 s fade.
  const dimLevel = () => {
    q(".dim").style.transition = "none";
    const v = Number(getComputedStyle(q(".dim")).opacity);
    q(".dim").style.transition = "";
    return v;
  };
  const snap = (p) => {
    results[p + "View"] = window.__mom.view;
    results[p + "Line"] = q(".line") ? q(".line").textContent : null;
    results[p + "Classes"] = q(".scene") ? q(".scene").className : null;
  };

  (async () => {
    await sleep(3200); // let her slide in and the dimming finish

    if (scenario === "nag") {
      snap("start");
      results.dim = dimLevel();
      results.snoozeLabel = q(".snooze").textContent;
      results.restLabel = q(".rest").textContent;
      results.happyFace = getComputedStyle(q(".face.happy")).display;
      results.chappal = getComputedStyle(q(".chappal-arm")).display;
      results.pauses = window.__pauses;
      const wheel = new WheelEvent("wheel", { deltaY: 300, bubbles: true, cancelable: true });
      document.body.dispatchEvent(wheel);
      results.wheelBlocked = wheel.defaultPrevented;
      q(".snooze").click();
      await sleep(400);
      results.snoozeSent = sent("mom-snooze");
      snap("toast");
      await sleep(5200);
      snap("end");
      results.hostGone = !host();
    }

    if (scenario === "level3") {
      snap("start");
      results.dim = dimLevel();
      results.angryFace = getComputedStyle(q(".face.angry")).display;
      results.chappal = getComputedStyle(q(".chappal-arm")).display;
      const moves = [];
      for (let i = 0; i < 6; i++) {
        const r = q(".snooze").getBoundingClientRect();
        q(".stage").dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
        moves.push(q(".snooze").style.transform || "none");
        await sleep(350);
      }
      results.moves = moves;
      results.finalLabel = q(".snooze").textContent;
      q(".snooze").click();
      await sleep(300);
      results.snoozeSent = sent("mom-snooze");
    }

    if (scenario === "break") {
      q(".rest").click();
      await sleep(400);
      results.breakSent = sent("mom-break");
      snap("break");
      results.calmFace = getComputedStyle(q(".face.calm")).display;
      results.timer1 = q(".timer").textContent;
      results.urgentShown = visible(".urgent");
      results.restHidden = !visible(".rest");
      await sleep(2100);
      results.timer2 = q(".timer").textContent;
      q(".urgent").click();
      await sleep(400);
      results.urgentSent = sent("mom-urgent");
      snap("after");
      const s = window.__state();
      results.afterLevel = s.level;
      results.afterSnoozed = !!s.snoozedUntil;
      results.afterBreak = s.breakUntil;
    }

    if (scenario === "night") {
      snap("start");
      results.snoozeLabel = q(".snooze").textContent;
      results.restLabel = q(".rest").textContent;
      q(".rest").click();
      await sleep(400);
      snap("break");
      results.timer = q(".timer").textContent;
    }

    if (scenario === "strict") {
      snap("start");
      results.bubbleBg = getComputedStyle(q(".bubble")).backgroundColor;
      q(".rest").click();
      await sleep(400);
      snap("break");
    }

    if (scenario === "tamper") {
      host().remove();
      results.removed = !host();
      await sleep(1500);
      results.remounted = !!host() && window.__mom.view === "nag";
      const key = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
      document.body.dispatchEvent(key);
      results.keyBlocked = key.defaultPrevented;
    }

    if (scenario === "none") snap("start");

    results.errors = window.__errors;
    const pre = document.createElement("pre");
    pre.id = "mom-results";
    pre.textContent = JSON.stringify(results);
    document.body.appendChild(pre);
  })();
})();
