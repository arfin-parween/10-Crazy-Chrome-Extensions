// Plays one scenario on a repo page and writes what happened into
// <pre id="rmc-results"> for test/run.mjs. #shot=... just sets up a screenshot.
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  // Headless Chrome runs on virtual time, which races ahead while a stream is
  // still arriving over the real network. So waits are paced by a real round
  // trip to the mock (it answers /__tick after ~10 real ms), not by the clock.
  const tick = () => fetch("/__tick").then((res) => res.text());
  const sleep = async (ms) => {
    for (let i = 0; i < Math.ceil(ms / 10); i++) await tick();
  };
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

  const rmc = () => window.__rmc;
  const $ = (sel) => rmc().root.querySelector(sel);
  const $$ = (sel) => [...rmc().root.querySelectorAll(sel)];
  const shown = (sel) => !!$(sel) && !$(sel).hidden;
  const busy = () => $(".review").getAttribute("aria-busy") === "true";
  const serverLog = () => fetch("/__log").then((res) => res.json());
  const lastRequest = async () => {
    const log = await serverLog();
    const m = log.messages[log.messages.length - 1];
    return m ? { body: m.body, headers: m.headers, count: log.messages.length } : null;
  };
  async function roastAndWait() {
    $(".fab").click();
    r.statusAtStart = $(".status").textContent;
    r.focusAfterOpen = rmc().root.activeElement && rmc().root.activeElement.className;
    await until(() => !busy() || !shown(".panel"));
  }
  // Short-lived states (the "reading" status, a half-rendered review) are
  // recorded as they happen, not polled.
  function watch() {
    const seen = { statuses: [], streamingShown: false };
    new MutationObserver(() => seen.statuses.push($(".status").textContent)).observe($(".status"), { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => {
      if (busy() && $(".review").children.length > 0) seen.streamingShown = true;
    }).observe($(".review"), { childList: true });
    seen.reading = () => seen.statuses.find((t) => t.includes("reading")) || "";
    return seen;
  }
  const errorText = () => (shown(".error") ? $(".error p").textContent : "");

  const scenarios = {
    async file() {
      await until(() => rmc() && shown(".fab"));
      r.button = $(".fab").textContent;
      const seen = watch();
      $(".fab").click();
      r.statusAtStart = $(".status").textContent;
      r.focusAfterOpen = rmc().root.activeElement && rmc().root.activeElement.className;
      await until(() => !busy());
      r.statusReading = seen.reading();
      r.streamingShown = seen.streamingShown;
      r.fullLength = rmc().text.length;
      r.headings = $$(".review h3").map((x) => x.textContent);
      r.bullets = $$(".review li").length;
      r.codeBlocks = $$(".review pre").length;
      r.strong = $$(".review strong").length;
      r.inlineCode = $$(".review li code").length;
      r.score = shown(".score") ? $(".score").textContent : "";
      r.scoreLevel = $(".score").dataset.level;
      r.meta = $(".meta").textContent;
      r.copyShown = shown("footer .ghost");
      r.againEnabled = !$$("footer .ghost")[1].disabled;
      r.request = await lastRequest();
      $(".panel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await sleep(50);
      r.closedByEscape = !shown(".panel") && shown(".fab");
      r.focusAfterClose = rmc().root.activeElement && rmc().root.activeElement.className;
    },

    async again() {
      await until(() => rmc() && shown(".fab"));
      await roastAndWait();
      const first = rmc().text;
      $$("footer .ghost")[1].click();
      r.clearedOnAgain = $(".review").children.length === 0 && busy();
      await until(() => !busy());
      r.sameText = rmc().text === first;
      r.requests = (await serverLog()).messages.length;
    },

    async html() {
      await until(() => rmc() && shown(".fab"));
      await roastAndWait();
      r.imgs = $$("img").length + document.querySelectorAll("img").length;
      r.pwned = window.__pwned === 1;
      r.shownAsText = $(".review p").textContent.includes('<img src=x onerror="window.__pwned=1">');
    },

    async pr() {
      await until(() => rmc() && shown(".fab"));
      r.button = $(".fab").textContent;
      const seen = watch();
      $(".fab").click();
      r.statusAtStart = $(".status").textContent;
      await until(() => !busy());
      r.statusReading = seen.reading();
      r.title = $(".what").textContent;
      r.request = await lastRequest();
    },

    async spa() {
      await sleep(300);
      r.onRepoHome = shown(".fab");
      history.pushState(null, "", "/demo/todo-api/blob/main/src/server.js");
      await until(() => shown(".fab"), 2000);
      r.afterPushToFile = shown(".fab") && $(".fab").textContent;
      history.pushState(null, "", "/demo/todo-api/pull/7/files");
      await until(() => $(".fab").textContent.includes("PR"), 2000);
      r.afterPushToPr = $(".fab").textContent;
      history.pushState(null, "", "/demo/todo-api/issues");
      await until(() => !shown(".fab"), 2000);
      r.afterPushToIssues = shown(".fab");
    },

    async error() {
      await until(() => rmc() && shown(".fab"));
      await roastAndWait();
      await until(() => shown(".error"), 3000);
      r.error = errorText();
      r.action = shown(".error") && $(".error button") ? $(".error button").textContent : "";
      r.partial = rmc().text;
      if ($(".error button")) {
        $(".error button").click();
        await sleep(50);
      }
      r.optionsOpened = chrome.__log.optionsOpened;
      const log = await serverLog();
      r.apiCalls = log.messages.length;
      r.rawFetches = log.raw;
      r.againEnabled = !$$("footer .ghost")[1].disabled;
    },

    async cutoff() {
      await until(() => rmc() && shown(".fab"));
      await roastAndWait();
      r.meta = $(".meta").textContent;
    },

    async close() {
      await until(() => rmc() && shown(".fab"));
      $(".fab").click();
      await until(() => rmc().text.length > 0);
      r.gotFirstChunk = rmc().text.length > 0;
      $(".close").click();
      r.panelHidden = !shown(".panel");
      await until(() => false, 400);
      const log = await serverLog();
      r.aborted = log.aborted;
      r.disconnects = chrome.__log.disconnects;
      // and a new roast still works afterwards
      history.pushState(null, "", "/demo/todo-api/blob/main/src/server.js");
    },

    async strict() {
      await until(() => rmc() && shown(".fab"));
      await roastAndWait();
      r.headings = $$(".review h3").length;
      r.score = $(".score").textContent;
      r.styled = getComputedStyle($(".panel")).position;
    }
  };

  // Screenshot scenes: a finished roast, or one mid-stream.
  const shots = {
    async done() {
      await until(() => rmc() && shown(".fab"));
      await roastAndWait();
    },
    async button() {
      await until(() => rmc() && shown(".fab"));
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
    pre.id = "rmc-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  })();
})();
