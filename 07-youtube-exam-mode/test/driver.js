// Plays one scenario on the demo watch page and writes what happened into
// <pre id="yem-results"> for test/run.mjs. #shot=... just sets up a screenshot.
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  // Headless Chrome runs on virtual time, which races ahead of real network
  // replies. So waits are paced by a real round trip to the mock (it answers
  // /__tick after ~10 real ms), not by the clock.
  const tick = () => fetch("/__tick").then((res) => res.text());
  async function until(fn, ms = 10000) {
    for (let i = 0; i < ms / 10; i++) {
      if (fn()) return true;
      await tick();
    }
    return fn();
  }
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => r.errors.push(String(e.reason && (e.reason.stack || e.reason))));

  const yem = () => window.__yem;
  const $ = (sel) => yem().root.querySelector(sel);
  const $$ = (sel) => [...yem().root.querySelectorAll(sel)];
  const shown = (sel) => !!$(sel) && !$(sel).hidden;
  const P = () => window.__player;
  const video = () => document.querySelector("video");
  const pill = () => $(".pill").textContent;
  const log = () => fetch("/__log").then((res) => res.json());
  const overlayUp = () => shown(".overlay");
  const active = () => yem().state.active;
  const text = (sel) => ($(sel) ? $(sel).textContent : null);

  // Play forward like a real player (a timeupdate every 2 s at most), and stop
  // early if something paused the video (a quiz).
  async function playTo(t, step = 2) {
    while (P().t < t && !P().paused) {
      P().advance(Math.min(step, t - P().t));
      await tick();
    }
    await tick();
  }
  async function turnOn() {
    await until(() => yem() && $(".pill") && yem().host.style.display === "block");
    $(".pill").click();
    await until(() => pill().startsWith("🎓 Quiz at") || pill().includes("No transcript") || pill().includes("error"), 30000);
  }
  async function waitForQuestion() {
    await until(() => overlayUp() && ($(".option") || $(".error") || $(".score")), 15000);
  }
  // Answer the question on screen: right, or wrong on purpose.
  async function answer(right) {
    const a = active();
    const item = a.order[a.i];
    const n = right ? item.answer : (item.answer + 1) % item.options.length;
    $$(".option")[n].click();
    await tick();
  }
  async function next() {
    $(".primary").click();
    await tick();
  }
  async function answerAll(pattern) {
    for (const right of pattern) {
      await answer(right);
      await next();
    }
  }

  const scenarios = {
    async basic() {
      await until(() => yem() && $(".pill") && yem().host.style.display === "block");
      r.pillOff = pill();
      $(".pill").click();
      r.pillLoading = pill();
      await until(() => pill().startsWith("🎓 Quiz at"), 30000);
      r.pillOn = pill();
      r.pressed = $(".pill").getAttribute("aria-pressed");
      r.lines = yem().state.lines.length;
      r.panelOpens = window.__panelOpens;
      const panel = document.querySelector("ytd-engagement-panel-section-list-renderer");
      r.panelAfter = panel && panel.getAttribute("visibility");

      video().play();
      await playTo(130);
      r.requestsAt130 = (await log()).messages.length;
      await playTo(136);
      for (let i = 0; i < 100 && (await log()).messages.length === 0; i++) await tick();
      const l = await log();
      r.requestsAt136 = l.messages.length;
      const body = l.messages[0] && l.messages[0].body;
      if (body) {
        const stamps = [...body.messages[0].content.matchAll(/^\[(\d+):(\d{2})\]/gm)].map((m) => Number(m[1]) * 60 + Number(m[2]));
        r.request = {
          lines: stamps.length,
          first: stamps[0],
          last: stamps[stamps.length - 1],
          title: /^Video: (.*)$/m.exec(body.messages[0].content)[1],
          asks: /Write (\d+) questions/.exec(body.messages[0].content)[1],
          format: body.output_config.format && body.output_config.format.type,
          effort: body.output_config.effort,
          fallbacks: body.fallbacks
        };
      }
      await playTo(200);
      r.pausedAt = P().t;
      r.paused = P().paused;
      r.overlay = overlayUp();
      r.loadingShown = !!$(".status");
      r.title = text("h2");
      r.sub = text(".sub");
      r.question = text(".question");
      r.options = $$(".option").length;
      r.focus = yem().root.activeElement && yem().root.activeElement.className;
      r.skipShown = !!$(".skip");
      video().play(); // the K key, a media key...
      r.stillPaused = P().paused;

      await answer(true);
      r.fb1 = { text: text(".feedback"), cls: $(".feedback").className, disabled: $$(".option").every((o) => o.disabled) };
      await next();
      await answer(false);
      r.fb2 = { text: text(".feedback"), cls: $(".feedback").className, right: $$(".option[data-state=right]").length, wrong: $$(".option[data-state=wrong]").length };
      await next();
      await answer(true);
      r.lastButton = text(".primary");
      await next();
      r.result = { title: text("h2"), score: text(".score"), level: $(".score").dataset.level, missed: $$(".missed li").length, button: text(".primary"), meta: text(".meta") };
      $(".primary").click();
      await tick();
      r.after = { playing: !P().paused, overlay: overlayUp(), pill: pill(), results: yem().state.results.length };
      r.playerClicks = window.__playerClicks;
      r.requests = (await log()).messages.length;
    },

    async keys() {
      await turnOn();
      video().play();
      await playTo(200);
      await waitForQuestion();
      const before = window.__docKeys;
      yem().root.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true, composed: true }));
      await tick();
      r.picked = active().picked;
      r.answered = !!$(".feedback");
      r.keysReachedPage = window.__docKeys - before;
    },

    async seek() {
      await turnOn();
      video().play();
      await playTo(100);
      video().currentTime = 400;
      await tick();
      r.pillAfterSeek = pill();
      await playTo(430);
      r.quizAfterSkip = overlayUp();
      r.requestsAfterSkip = (await log()).messages.length;
      video().currentTime = 170;
      await tick();
      r.pillAfterBack = pill();
      await playTo(200);
      await waitForQuestion();
      r.quizAfterBack = overlayUp();
      r.sub = text(".sub");
    },

    async strict() {
      await turnOn();
      video().play();
      await playTo(200);
      await waitForQuestion();
      await answerAll([false, false, true]);
      r.fail = { title: text("h2"), score: text(".score"), level: $(".score").dataset.level, status: text(".status"), button: text(".primary") };
      $(".primary").click();
      await tick();
      r.back = { t: P().t, playing: !P().paused, pill: pill(), overlay: overlayUp() };
      await playTo(200);
      await waitForQuestion();
      r.again = { overlay: overlayUp(), sub: text(".sub"), at: P().t };
      await answerAll([true, true, false]);
      r.pass = { title: text("h2"), score: text(".score"), button: text(".primary") };
      r.requests = (await log()).messages.length;
    },

    async relaxed() {
      await turnOn();
      video().play();
      await playTo(200);
      await waitForQuestion();
      r.skipShown = !!$(".skip");
      $(".skip").click();
      await tick();
      r.after = { playing: !P().paused, overlay: overlayUp(), results: yem().state.results.length };
      video().currentTime = 150;
      await tick();
      await playTo(200);
      r.quizzedAgain = overlayUp();
    },

    async ending() {
      await turnOn();
      video().play();
      await playTo(330);
      await waitForQuestion();
      r.first = text(".sub");
      await answerAll([true, true, true]);
      $(".primary").click();
      await playTo(630);
      await waitForQuestion();
      r.second = text(".sub");
      await answerAll([true, false, false]);
      $(".primary").click();
      await playTo(800);
      await waitForQuestion();
      r.ended = P().t;
      r.final = text(".sub");
      await answerAll([false, true, true]);
      r.finalButton = text(".primary");
      $(".primary").click();
      await tick();
      r.report = { title: text("h2"), grade: text(".grade"), line: text(".score-line"), rewatch: $$(".missed li").length, firstLink: text(".missed .link") };
      $(".missed .link").click();
      await tick();
      r.afterRewatch = { t: P().t, playing: !P().paused, overlay: overlayUp() };
    },

    async ads() {
      await turnOn();
      video().play();
      await playTo(170);
      P().ad(true, 175); // an ad whose own clock runs past 3:00
      for (let i = 0; i < 6; i++) {
        P().advance(2);
        await tick();
      }
      r.quizDuringAd = overlayUp();
      r.pausedDuringAd = P().paused;
      P().ad(false);
      await tick();
      r.backAt = P().t;
      await playTo(200);
      await waitForQuestion();
      r.quizAfterAd = overlayUp();
      r.sub = text(".sub");
    },

    async notranscript() {
      await turnOn();
      r.pill = pill();
      r.state = $(".pill").dataset.state;
      r.tooltip = $(".pill").title;
      r.on = yem().state.on;
    },

    async lazy() {
      await turnOn();
      r.pill = pill();
      r.lines = yem().state.lines && yem().state.lines.length;
    },

    async spa() {
      await turnOn();
      r.firstVideo = yem().state.lines[0].t;
      video().play();
      await playTo(50);
      window.__nav("cssgrid06", "CSS grid in 5 minutes");
      await until(() => pill() === "🎓 Exam Mode");
      r.pillAfterNav = pill();
      r.onAfterNav = yem().state.on;
      await turnOn();
      r.pill = pill();
      r.secondVideo = yem().state.lines[0].t;
      r.lines = yem().state.lines.length;
      r.fetched = (await log()).transcripts;
      window.__nav("gitbranch12", "Git branches in 12 minutes");
      await tick();
      history.pushState(null, "", "/feed/subscriptions");
      yem().sync();
      r.hiddenOffWatch = yem().host.style.display;
    },

    async auto() {
      await until(() => yem() && $(".pill") && pill().startsWith("🎓 Quiz at"), 30000);
      r.pill = pill();
      r.on = yem().state.on;
    },

    async quiet() {
      await turnOn();
      video().play();
      await playTo(190);
      r.pausedAt190 = P().paused;
      r.overlayAt190 = overlayUp();
      r.requestsAt190 = (await log()).messages.length;
      await playTo(380);
      await waitForQuestion();
      r.secondQuiz = overlayUp() && text(".sub");
    },

    async error() {
      await turnOn();
      video().play();
      await playTo(200);
      await until(() => !overlayUp() || $(".error") || $(".option"), 20000);
      r.paused = P().paused;
      r.overlay = overlayUp();
      r.error = text(".error p");
      r.action = $(".actions .ghost") ? text(".actions .ghost") : "";
      if ($(".actions .ghost")) {
        $(".actions .ghost").click();
        await tick();
      }
      r.optionsOpened = chrome.__log.optionsOpened;
      if ($(".primary")) $(".primary").click();
      await tick();
      r.after = { playing: !P().paused, overlay: overlayUp() };
      r.requests = (await log()).messages.length;
    },

    async slow() {
      await turnOn();
      video().play();
      await playTo(200);
      r.loading = text(".status");
      r.pausedWhileLoading = P().paused;
      await until(() => !!$(".option"), 15000);
      r.questionAfter = !!$(".option");
    },

    async html() {
      await turnOn();
      video().play();
      await playTo(200);
      await waitForQuestion();
      r.question = text(".question");
      r.imgs = $$("img").length + document.querySelectorAll("img").length;
      r.pwned = window.__pwned === 1;
    },

    async strictpage() {
      await turnOn();
      video().play();
      await playTo(200);
      await waitForQuestion();
      await answerAll([true, true, true]);
      r.score = text(".score");
      r.styled = getComputedStyle($(".overlay")).position;
    }
  };

  // Screenshot scenes.
  const shots = {
    async pill() {
      await turnOn();
      video().play();
      await playTo(83);
    },
    async quiz() {
      await turnOn();
      video().play();
      await playTo(200);
      await waitForQuestion();
      await answer(true);
      await next();
      await answer(false);
    },
    async report() {
      await turnOn();
      video().play();
      for (const pattern of [[true, true, true], [true, false, true]]) {
        await playTo(800);
        await waitForQuestion();
        await answerAll(pattern);
        $(".primary").click();
        await tick();
      }
      await playTo(800);
      await waitForQuestion();
      await answerAll([true, true, false]);
      $(".primary").click();
    }
  };

  (async () => {
    if (q.get("shot")) {
      try {
        await shots[q.get("shot")]();
      } catch (_) {}
      return;
    }
    const run = scenarios[q.get("run")];
    if (!run) return;
    try {
      await run();
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "yem-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  })();
})();
