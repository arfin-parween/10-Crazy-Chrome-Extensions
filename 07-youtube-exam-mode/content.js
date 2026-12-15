// YouTube Exam Mode content script. A 🎓 pill on the player turns it on.
// Then every few minutes of video it pauses and quizzes you on that part.
// It never sees the API key: the background asks Claude for the questions.
(() => {
  const ID = "youtube-exam-mode";
  if (window.__yemStop) window.__yemStop();

  // ---------- DOM helpers (no innerHTML: the questions are written by a model) ----------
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
  const clock = ExamCore.clock;

  const MESSAGES = {
    "no-key": ["Add your Anthropic API key first. It stays in this browser.", "Open settings"],
    "bad-key": ["Anthropic didn't accept your API key. Check it in settings.", "Open settings"],
    forbidden: ["Your API key can't use this model. Pick another one in settings.", "Open settings"],
    "rate-limit": ["Too many requests at once. Wait a minute."],
    busy: ["Claude is busy right now."],
    offline: ["Couldn't reach Anthropic. Check your internet connection."],
    refusal: ["Claude declined to write questions for this part."],
    "bad-json": ["Claude's questions for this part didn't come out right."],
    "cut-off": ["Claude's questions for this part were cut off."],
    "no-transcript": ["This video has no transcript, so there's nothing to quiz you on."],
    "transcript-timeout": ["YouTube didn't open the transcript in time. Turn Exam Mode off and on to try again."]
  };
  function describe(err) {
    if (MESSAGES[err.code]) return MESSAGES[err.code];
    if (err.code === "bad-request") return [`Anthropic rejected the request: ${err.detail || "no details"}`];
    return [`Something went wrong${err.status ? ` (HTTP ${err.status})` : ""}: ${err.detail || err.code}`];
  }

  // ---------- the pill and the overlay, in a shadow root inside the player ----------
  const host = h("div", { id: ID });
  host.style.cssText = "all: initial; display: none; position: absolute; inset: 0; z-index: 70; pointer-events: none;";
  const root = host.attachShadow({ mode: "open" });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS());
    root.adoptedStyleSheets = [sheet];
  } catch (_) {
    root.append(h("style", { text: CSS() }));
  }
  const pill = h("button", { class: "pill", type: "button", "aria-pressed": "false" });
  const overlay = h("section", { class: "overlay", role: "dialog", "aria-modal": "true", "aria-labelledby": "yem-title", hidden: true });
  root.append(pill, overlay);
  // Clicks and keys inside belong to us, not to YouTube's player (which would
  // play, pause or seek on them).
  for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "keydown", "keyup", "keypress", "wheel"]) {
    host.addEventListener(type, (e) => {
      if (type.startsWith("key") && overlay.hidden) return;
      e.stopPropagation();
    });
  }

  // ---------- state ----------
  let settings = ExamCore.settings();
  let video = null; // the <video>
  let player = null; // #movie_player
  let vid = null; // the video id on screen
  let s = fresh(); // this video's exam state
  let lastHref = "";

  function fresh() {
    return {
      on: false,
      loading: false,
      error: null,
      lines: null,
      lastCp: 0,
      nextCp: 0,
      prevT: 0,
      quizzes: new Map(), // "from-to" → {status: "loading"|"ready"|"error", questions, error, cost, model}
      done: new Set(), // stretches already answered (rewatching them doesn't quiz again)
      results: [], // {from, to, correct, total, missed: [{question, at}]}
      active: null, // the quiz on screen
      reported: false
    };
  }

  const atEnd = () => !!video && video.duration > 0 && video.currentTime >= video.duration - 0.5;
  const isAd = () => !!player && player.classList.contains("ad-showing");
  const key = (from, to) => `${from}-${to}`;

  function setPill() {
    pill.setAttribute("aria-pressed", String(s.on));
    pill.dataset.state = s.error ? "error" : s.on ? "on" : "off";
    pill.title = s.error ? describe(s.error)[0] : s.on ? "Exam Mode is on. Click to turn it off." : "Quiz me on this video";
    if (s.error) pill.textContent = `🎓 ${s.error.code === "no-transcript" ? "No transcript" : "Exam Mode: error"}`;
    else if (!s.on) pill.textContent = "🎓 Exam Mode";
    else if (s.loading) pill.textContent = "🎓 Reading the transcript…";
    else pill.textContent = `🎓 Quiz at ${clock(s.nextCp)}`;
  }

  // ---------- turning it on ----------
  async function turnOn() {
    const id = vid;
    s.on = true;
    s.error = null;
    s.loading = true;
    setPill();
    const got = await YemTranscript.read(() => vid === id && s.on);
    if (vid !== id || !s.on) return;
    s.loading = false;
    if (got.error) {
      s.on = false;
      s.error = { code: got.error };
      return setPill();
    }
    s.lines = got.lines;
    placeCheckpoints();
    setPill();
  }
  function turnOff() {
    s.on = false;
    s.error = null;
    closeOverlay();
    setPill();
  }
  pill.addEventListener("click", () => (s.on ? turnOff() : turnOn()));

  function placeCheckpoints() {
    const t = video ? video.currentTime : 0;
    s.lastCp = ExamCore.lastCheckpoint(t, settings.every);
    s.nextCp = ExamCore.nextCheckpoint(t, settings.every);
    s.prevT = t;
  }

  // ---------- asking for questions ----------
  function request(from, to) {
    const k = key(from, to);
    if (s.quizzes.has(k)) return s.quizzes.get(k);
    const lines = ExamCore.between(s.lines, from, to);
    const q = { status: "loading", from, to, lines };
    s.quizzes.set(k, q);
    if (ExamCore.words(lines) < YEM_MIN_WORDS) {
      q.status = "ready";
      q.questions = [];
      q.quiet = true;
      return q;
    }
    const id = vid;
    chrome.runtime
      .sendMessage({ type: "yem-quiz", video: { id, title: videoTitle() }, from, to, lines })
      .then((res) => res || { ok: false, code: "unknown", detail: "no answer from the extension" })
      .catch((err) => ({ ok: false, code: "unknown", detail: String((err && err.message) || err) }))
      .then((res) => {
        if (vid !== id) return;
        Object.assign(q, res.ok ? { status: "ready", questions: res.questions } : { status: "error", error: res }, { cost: res.cost, model: res.model });
        if (s.active && s.active.quiz === q) showQuiz();
      });
    return q;
  }
  function videoTitle() {
    return document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube$/, "");
  }

  // ---------- the clock ----------
  function onTime() {
    if (!s.on || !s.lines || isAd() || !video) return;
    const t = video.currentTime;
    if (s.active) {
      s.prevT = t;
      return;
    }
    if (t >= s.nextCp - YEM_PREFETCH && !s.done.has(key(s.lastCp, s.nextCp))) request(s.lastCp, s.nextCp);
    if (ExamCore.crossed(s.prevT, t, s.nextCp)) {
      const from = s.lastCp;
      const to = s.nextCp;
      s.lastCp = to;
      s.nextCp = to + settings.every * 60;
      setPill();
      if (!s.done.has(key(from, to))) startQuiz(from, to);
    }
    s.prevT = t;
  }
  function onSeeked() {
    if (!s.on || !s.lines || s.active || isAd()) return;
    placeCheckpoints();
    setPill();
  }
  function onPlay() {
    // While a quiz is up, the video stays paused (the K key, a media key...).
    if (s.active && !s.active.leaving && !isAd()) video.pause();
  }
  function onEnded() {
    if (!s.on || !s.lines || s.active || isAd()) return;
    const from = s.lastCp;
    const to = Math.ceil(video.duration || video.currentTime);
    if (to - from >= YEM_FINAL_MIN && !s.done.has(key(from, to))) {
      s.lastCp = to;
      startQuiz(from, to, true);
    } else reportCard();
  }

  // ---------- the quiz ----------
  function startQuiz(from, to, last = false) {
    const quiz = request(from, to);
    if (quiz.status === "ready" && !quiz.questions.length) {
      // Nothing to ask here (no speech, or Claude found nothing taught). Keep watching.
      s.done.add(key(from, to));
      if (last) reportCard();
      return;
    }
    video.pause();
    s.active = { quiz, last, i: 0, picked: null, correct: 0, missed: [], order: null };
    showQuiz();
  }

  function card(...children) {
    overlay.replaceChildren(h("div", { class: "card" }, ...children));
    overlay.hidden = false;
    // An unanswered question: the first option. Otherwise the main button.
    const first = overlay.querySelector(".option:not(:disabled)") || overlay.querySelector("button.primary") || overlay.querySelector("button");
    if (first) first.focus();
  }
  function header(title, sub) {
    return h(
      "header",
      {},
      h("div", {}, h("h2", { id: "yem-title", text: title }), sub ? h("p", { class: "sub", text: sub }) : null),
      settings.mode === "relaxed" && s.active && !s.active.leaving ? h("button", { type: "button", class: "ghost skip", text: "Skip quiz", onclick: () => finishQuiz(true) }) : null
    );
  }

  function showQuiz() {
    const a = s.active;
    if (!a) return;
    const q = a.quiz;
    const range = `${clock(q.from)} to ${clock(q.to)}`;
    if (q.status === "loading") {
      return card(header("🎓 Exam time", range), h("p", { class: "status", role: "status", text: "Claude is writing your questions…" }));
    }
    if (q.status === "error") {
      const [text, action] = describe(q.error);
      return card(
        header("🎓 Exam time", range),
        h("div", { class: "error", role: "alert" }, h("p", { text: `${text} So no quiz this time.` })),
        h(
          "div",
          { class: "actions" },
          action ? h("button", { type: "button", class: "ghost", text: action, onclick: () => chrome.runtime.sendMessage({ type: "yem-open-options" }) }) : null,
          h("button", { type: "button", class: "primary", text: "▶ Keep watching", onclick: () => finishQuiz(true) })
        )
      );
    }
    if (!q.questions.length) return finishQuiz(true);
    if (!a.order) a.order = q.questions.map((x) => ExamCore.shuffle(x));
    if (a.i >= a.order.length) return showResult();
    const item = a.order[a.i];
    const answered = a.picked != null;
    const options = item.options.map((text, n) => {
      const state = !answered ? null : n === item.answer ? "right" : n === a.picked ? "wrong" : "dim";
      return h(
        "button",
        { type: "button", class: "option", "data-state": state, disabled: answered, onclick: () => pick(n) },
        h("span", { class: "letter", text: "ABCDEF"[n] }),
        h("span", { text })
      );
    });
    const right = answered && a.picked === item.answer;
    card(
      header("🎓 Exam time", `${range} · question ${a.i + 1} of ${a.order.length}`),
      h("p", { class: "question", text: item.question }),
      h("div", { class: "options", role: "group", "aria-label": "Answers" }, ...options),
      answered
        ? h(
            "div",
            { class: right ? "feedback right" : "feedback wrong", role: "status" },
            h("strong", { text: right ? "✅ Correct." : "❌ Not quite." }),
            " ",
            item.explanation,
            h("span", { class: "at", text: ` Explained at ${clock(item.at)}.` })
          )
        : null,
      answered ? h("div", { class: "actions" }, h("button", { type: "button", class: "primary", text: a.i + 1 < a.order.length ? "Next question" : "See my score", onclick: next })) : null
    );
  }
  function pick(n) {
    const a = s.active;
    if (!a || a.picked != null) return;
    a.picked = n;
    const item = a.order[a.i];
    if (n === item.answer) a.correct++;
    else a.missed.push({ question: item.question, at: item.at });
    showQuiz();
  }
  function next() {
    const a = s.active;
    a.i++;
    a.picked = null;
    showQuiz();
  }

  function showResult() {
    const a = s.active;
    const q = a.quiz;
    const total = a.order.length;
    const passed = settings.mode !== "strict" || a.correct >= ExamCore.passMark(total);
    const rewatch = a.missed.map((m) =>
      h("li", {}, h("button", { type: "button", class: "link", text: `⏪ ${clock(m.at)}`, onclick: () => leave(m.at) }), " ", m.question)
    );
    card(
      header(passed ? "🎓 Quiz done" : "🎓 Not this time", `${clock(q.from)} to ${clock(q.to)}`),
      h("p", { class: "score", "data-level": a.correct === total ? "good" : passed ? "ok" : "bad", text: `${a.correct} / ${total}` }),
      passed
        ? null
        : h("p", { class: "status", text: `Strict mode needs ${ExamCore.passMark(total)} right. Back to ${clock(q.from)} to watch this part again.` }),
      rewatch.length && passed ? h("div", {}, h("p", { class: "sub", text: "Rewatch what you missed:" }), h("ul", { class: "missed" }, ...rewatch)) : null,
      h(
        "div",
        { class: "actions" },
        passed
          ? h("button", { type: "button", class: "primary", text: a.last || atEnd() ? "See my report card" : "▶ Keep watching", onclick: () => finishQuiz(false) })
          : h("button", { type: "button", class: "primary", text: `⏪ Back to ${clock(q.from)}`, onclick: () => failStrict() })
      ),
      q.model ? h("p", { class: "meta", text: `${(YEM_MODELS[q.model] || {}).name || q.model} · ${ExamCore.money(q.cost)}` }) : null
    );
  }

  function record() {
    const a = s.active;
    if (!a || !a.order) return;
    s.results.push({ from: a.quiz.from, to: a.quiz.to, correct: a.correct, total: a.order.length, missed: a.missed });
  }
  function finishQuiz(skipped) {
    const a = s.active;
    if (!a) return;
    if (!skipped || a.i > 0) record();
    s.done.add(key(a.quiz.from, a.quiz.to));
    // The last checkpoint can land right at the end of the video.
    const last = a.last || atEnd();
    a.leaving = true;
    closeOverlay();
    if (last) reportCard();
    else video.play();
  }
  function leave(at) {
    // Rewatch a missed part: the quiz is done, the video jumps back.
    const a = s.active;
    record();
    s.done.add(key(a.quiz.from, a.quiz.to));
    a.leaving = true;
    closeOverlay();
    video.currentTime = at;
    placeCheckpoints();
    setPill();
    video.play();
  }
  function failStrict() {
    // Strict: back to the start of the part. The same quiz waits at the end of it.
    const a = s.active;
    record();
    const q = a.quiz;
    a.leaving = true;
    closeOverlay();
    video.currentTime = q.from;
    s.lastCp = q.from;
    s.nextCp = q.to;
    s.prevT = q.from;
    setPill();
    video.play();
  }
  function closeOverlay() {
    s.active = null;
    overlay.hidden = true;
    overlay.replaceChildren();
  }

  function reportCard() {
    if (s.reported || !s.results.length) return;
    s.reported = true;
    const correct = s.results.reduce((n, r) => n + r.correct, 0);
    const total = s.results.reduce((n, r) => n + r.total, 0);
    const g = ExamCore.grade(correct, total);
    const missed = s.results.flatMap((r) => r.missed);
    s.active = { report: true, leaving: true };
    card(
      header("📋 Report card", videoTitle()),
      h("p", { class: "grade", "data-letter": g.letter, text: g.letter }),
      h("p", { class: "score-line", text: `${correct} of ${total} right in ${s.results.length} ${s.results.length === 1 ? "quiz" : "quizzes"}. ${g.line}` }),
      missed.length
        ? h("div", {}, h("p", { class: "sub", text: "Rewatch these:" }), h("ul", { class: "missed" }, ...missed.map((m) => h("li", {}, h("button", { type: "button", class: "link", text: `⏪ ${clock(m.at)}`, onclick: () => { closeOverlay(); video.currentTime = m.at; video.play(); } }), " ", m.question))))
        : null,
      h("div", { class: "actions" }, h("button", { type: "button", class: "primary", text: "Close", onclick: closeOverlay }))
    );
  }

  overlay.addEventListener("keydown", (e) => {
    const a = s.active;
    if (!a || !a.order || a.i >= a.order.length) return;
    const n = "1234".indexOf(e.key) > -1 ? "1234".indexOf(e.key) : "abcd".indexOf(e.key.toLowerCase());
    if (n > -1 && a.picked == null && n < a.order[a.i].options.length) pick(n);
  });

  // ---------- following YouTube around ----------
  function attach() {
    const p = document.getElementById("movie_player");
    const v = p && p.querySelector("video");
    if (v !== video) {
      if (video) for (const [t, f] of EVENTS) video.removeEventListener(t, f);
      video = v;
      if (video) for (const [t, f] of EVENTS) video.addEventListener(t, f);
    }
    player = p;
    if (p && host.parentNode !== p) p.appendChild(host);
  }
  const EVENTS = [
    ["timeupdate", onTime],
    ["seeked", onSeeked],
    ["play", onPlay],
    ["ended", onEnded]
  ];

  function sync() {
    if (!ready) return; // settings first: "auto" decides what happens on a new video
    attach();
    if (location.href === lastHref) return;
    lastHref = location.href;
    const id = ExamCore.videoId(location.href);
    if (id === vid) return;
    vid = id;
    closeOverlay();
    s = fresh();
    host.style.display = id ? "block" : "none"; // (the "all: initial" style would beat [hidden])
    setPill();
    if (id && settings.auto) turnOn();
  }

  let ready = false;
  chrome.storage.sync
    .get("yemSettings")
    .catch(() => ({}))
    .then(({ yemSettings }) => {
      settings = ExamCore.settings(yemSettings);
      ready = true;
      sync();
    });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.yemSettings) return;
    const before = settings.every;
    settings = ExamCore.settings(changes.yemSettings.newValue);
    if (s.on && s.lines && settings.every !== before && !s.active) {
      placeCheckpoints();
      setPill();
    }
  });

  // YouTube changes videos without reloading the page.
  const timer = setInterval(sync, 1000);
  document.addEventListener("yt-navigate-finish", sync);
  sync();

  window.__yemStop = () => {
    clearInterval(timer);
    document.removeEventListener("yt-navigate-finish", sync);
    if (video) for (const [t, f] of EVENTS) video.removeEventListener(t, f);
    host.remove();
  };
  if (window.__YEM_TEST__) {
    window.__yem = { host, root, get state() { return s; }, get settings() { return settings; }, sync };
  }

  function CSS() {
    return `
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      button { font: inherit; cursor: pointer; }
      button:focus-visible { outline: 3px solid #7cc4ff; outline-offset: 2px; }
      .pill {
        pointer-events: auto; position: absolute; top: 12px; left: 12px;
        font: 600 14px/1 "Roboto", system-ui, -apple-system, "Segoe UI", sans-serif;
        padding: 9px 14px; border-radius: 999px; border: 1px solid rgba(255,255,255,.25);
        color: #fff; background: rgba(15, 15, 15, .72); backdrop-filter: blur(6px);
        transition: opacity .2s;
      }
      .pill:hover { background: rgba(30, 30, 30, .9); }
      .pill[data-state=on] { background: #1a56db; border-color: #5b8cff; }
      .pill[data-state=error] { background: rgba(120, 30, 20, .85); border-color: #e0634d; }
      .overlay {
        pointer-events: auto; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
        padding: 10px; background: rgba(5, 10, 25, .82); backdrop-filter: blur(4px);
        font: 16px/1.5 "Roboto", system-ui, -apple-system, "Segoe UI", sans-serif; color: #0f172a;
      }
      .card {
        width: min(620px, 100%); max-height: 100%; overflow-y: auto; background: #fffdf7; border-radius: 16px;
        padding: 16px 20px; box-shadow: 0 20px 60px rgba(0,0,0,.5); border-top: 6px solid #1a56db;
      }
      header { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 6px; }
      header > div { flex: 1; min-width: 0; }
      h2 { margin: 0; font-size: 18px; color: #1a3a8a; }
      .sub { margin: 2px 0 0; color: #5b6475; font-size: 13px; }
      .question { font-size: 17px; font-weight: 600; margin: 6px 0 10px; line-height: 1.4; }
      .options { display: grid; gap: 6px; }
      .option {
        display: flex; align-items: center; gap: 10px; text-align: left; width: 100%; font-size: 15px; line-height: 1.35;
        padding: 7px 10px; border-radius: 10px; border: 2px solid #d6dbe6; background: #fff; color: #0f172a;
      }
      .option:hover:not(:disabled) { border-color: #1a56db; background: #f2f6ff; }
      .option:disabled { cursor: default; }
      .option[data-state=right] { border-color: #1f9d55; background: #e8f7ee; }
      .option[data-state=wrong] { border-color: #d64545; background: #fdecec; }
      .option[data-state=dim] { opacity: .55; }
      .letter { flex: none; width: 24px; height: 24px; border-radius: 6px; background: #e6ebf5; font-weight: 700; font-size: 13px; display: grid; place-items: center; }
      .feedback { margin: 10px 0 0; padding: 8px 12px; border-radius: 10px; font-size: 14px; line-height: 1.4; }
      .feedback.right { background: #e8f7ee; }
      .feedback.wrong { background: #fdecec; }
      .at { color: #5b6475; }
      .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
      .primary { border: 0; border-radius: 10px; padding: 9px 16px; font-weight: 600; color: #fff; background: #1a56db; }
      .primary:hover { background: #1647b5; }
      .ghost { border: 1px solid #c4ccdb; border-radius: 10px; padding: 8px 12px; background: #fff; color: #1a3a8a; font-size: 13px; }
      .status { color: #1a3a8a; }
      .error { padding: 10px 12px; border-radius: 10px; background: #fdecec; border: 1px solid #f2b8b8; }
      .error p { margin: 0; }
      .score { font-size: 40px; font-weight: 800; margin: 6px 0; }
      .score[data-level=good] { color: #1f9d55; }
      .score[data-level=ok] { color: #b7791f; }
      .score[data-level=bad] { color: #d64545; }
      .grade { font-size: 64px; font-weight: 800; line-height: 1; margin: 6px 0; color: #1a56db; }
      .grade[data-letter=D], .grade[data-letter=F] { color: #d64545; }
      .missed { margin: 6px 0 0; padding-left: 18px; font-size: 14px; }
      .missed li { margin: 4px 0; }
      .link { border: 0; background: none; color: #1a56db; font-weight: 600; padding: 0; }
      .meta { margin: 12px 0 0; color: #8a93a5; font-size: 12px; text-align: right; }
      @media (max-width: 560px) { .card { padding: 14px 16px; } .question { font-size: 16px; } }
    `;
  }
})();
