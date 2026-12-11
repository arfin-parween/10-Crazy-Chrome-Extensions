// Plays one scenario against the real content script and writes what it saw
// into <pre id="dj-results"> for test/run.mjs to read.
(async () => {
  const scenario = new URLSearchParams(location.hash.slice(1)).get("scenario");
  if (!scenario) return;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = {};
  const host = () => document.getElementById("doomscroll-jail");
  const root = () => host() && host().shadowRoot;
  const jailShown = () => !!root() && !root().querySelector(".jail").hidden;
  const video = document.getElementById("player");
  const snapshot = (prefix) => {
    const s = window.__state();
    results[prefix + "Locked"] = s.locked;
    results[prefix + "Shown"] = jailShown();
    results[prefix + "Overflow"] = document.documentElement.style.overflow;
    results[prefix + "Muted"] = video.muted;
    results[prefix + "Used"] = s.usedSeconds;
    results[prefix + "Bails"] = s.bailsToday;
    results[prefix + "Wrong"] = s.wrongToday;
    results[prefix + "Solved"] = s.questionsSolved;
    results[prefix + "Needed"] = s.questionsNeeded;
  };

  function answer(correct) {
    const q = window.__dj.question;
    const r = root();
    if (q.type === "choice") {
      const i = correct ? q.answer : (q.answer + 1) % q.options.length;
      r.querySelectorAll(".option")[i].click();
    } else {
      const form = r.querySelector(".numeric");
      form.querySelector("input").value = String(correct ? q.answer : q.answer + 7);
      form.requestSubmit();
    }
  }

  await sleep(1500);

  if (scenario === "count") {
    await sleep(11000);
    snapshot("after");
    results.ticks = window.__sent.filter((m) => m.type === "dj-tick").length;
  }

  if (scenario === "lock") {
    snapshot("before");
    await sleep(8000);
    snapshot("after");
    results.hasQuestion = !!(window.__dj.question && root().querySelector(".q").textContent);
    results.progressText = root().querySelector(".progress").textContent;
  }

  if (scenario === "solve") {
    snapshot("locked");
    results.progressText = root().querySelector(".progress").textContent;
    answer(true);
    await sleep(300);
    results.feedback = root().querySelector(".feedback").textContent;
    await sleep(2500);
    snapshot("after");
    results.pill = root().querySelector(".pill").textContent;
  }

  if (scenario === "sentence") {
    snapshot("start");
    const first = window.__dj.question;
    answer(true);
    await sleep(2500);
    snapshot("mid");
    results.newQuestion = window.__dj.question !== first;
    results.doneDots = root().querySelectorAll(".dots i.done").length;
    answer(true);
    await sleep(2500);
    snapshot("end");
  }

  if (scenario === "wrong") {
    const first = window.__dj.question;
    answer(false);
    await sleep(300);
    snapshot("after");
    results.feedback = root().querySelector(".feedback").textContent;
    results.inputsDisabled = [...root().querySelectorAll(".answers button, .answers input")].every((b) => b.disabled);
    answer(true); // ignored during the cooldown
    await sleep(300);
    results.bailsDuringCooldown = window.__state().bailsToday;
    await sleep(16500);
    results.newQuestion = window.__dj.question !== first;
    results.inputsEnabledAgain = [...root().querySelectorAll(".answers button, .answers input")].some((b) => !b.disabled);
    results.stillLocked = window.__state().locked;
  }

  if (scenario === "wrong-shot") answer(false); // for the README screenshot

  if (scenario === "strict") {
    snapshot("locked");
    results.hasQuestion = !!(window.__dj.question && root().querySelector(".q").textContent);
    results.cellBg = getComputedStyle(root().querySelector(".cell")).backgroundColor;
    answer(true);
    await sleep(2500);
    snapshot("after");
  }

  if (scenario === "tamper") {
    const wheel = new WheelEvent("wheel", { deltaY: 400, bubbles: true, cancelable: true });
    document.body.dispatchEvent(wheel);
    results.wheelBlocked = wheel.defaultPrevented;
    const key = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    document.body.dispatchEvent(key);
    results.keyBlocked = key.defaultPrevented;
    host().remove();
    results.removed = !host();
    await sleep(1500);
    results.remounted = jailShown();
    video.muted = false;
    await sleep(1500);
    results.remutedVideo = video.muted;
    root().querySelector(".leave").click();
    results.closeTabSent = window.__sent.some((m) => m.type === "dj-close-tab");
  }

  results.errors = window.__errors;
  const pre = document.createElement("pre");
  pre.id = "dj-results";
  pre.textContent = JSON.stringify(results);
  document.body.appendChild(pre);
})();
