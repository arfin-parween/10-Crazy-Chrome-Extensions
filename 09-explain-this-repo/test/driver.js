// Plays one scenario on a repo page and writes what happened into
// <pre id="etr-results"> for test/pages.mjs. #shot=... just sets up a screenshot.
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

  const etr = () => window.__etr;
  const $ = (sel) => etr().root.querySelector(sel);
  const $$ = (sel) => [...etr().root.querySelectorAll(sel)];
  const shown = (sel) => !!$(sel) && !$(sel).hidden;
  const done = () => etr().walk && etr().walk.done;
  const serverLog = () => fetch("/__log").then((res) => res.json());
  const errorText = () => (shown(".body > .error") ? $(".body > .error p").textContent : "");
  const ready = () => until(() => etr() && shown(".fab"));
  async function explainAndWait() {
    $(".fab").click();
    await until(() => done() || shown(".body > .error"));
  }
  async function ask(question) {
    $(".ask-input").value = question;
    $(".ask").requestSubmit();
    const items = $$(".qa-item");
    const item = items[items.length - 1];
    await until(() => item.querySelector(".answer").getAttribute("aria-busy") === "false");
    return item;
  }
  // Short-lived states (each status line, a half-rendered walkthrough) are
  // recorded as they happen, not polled.
  function watch() {
    const seen = { statuses: [], streamingShown: false };
    new MutationObserver(() => seen.statuses.push($(".status").textContent)).observe($(".status"), { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => {
      if (!done() && $(".doc").children.length > 0) seen.streamingShown = true;
    }).observe($(".doc"), { childList: true });
    return seen;
  }

  const scenarios = {
    async explain() {
      await ready();
      r.button = $(".fab").textContent;
      const seen = watch();
      $(".fab").click();
      r.statusAtStart = $(".status").textContent;
      r.focusAfterOpen = etr().root.activeElement && etr().root.activeElement.className;
      r.askDisabledWhileBusy = $(".ask-btn").disabled && $(".ask-input").disabled;
      await until(done);
      r.statuses = [...new Set(seen.statuses.filter(Boolean).map((s) => s.replace(/ \d+s$/, "")))];
      r.streamingShown = seen.streamingShown;
      r.title = $(".what").textContent;
      r.headings = $$(".doc h3").map((x) => x.textContent);
      r.links = $$(".doc a.path").length;
      r.hrefs = $$(".doc a.path").map((a) => a.getAttribute("href"));
      r.linkTexts = $$(".doc a.path").map((a) => a.textContent);
      r.missing = $$(".doc .missing").map((x) => x.textContent);
      r.codeBlocks = $$(".doc pre").length;
      r.plainCode = $$(".doc li > code, .doc p > code, .doc strong > code").map((x) => x.textContent);
      r.linksNote = shown(".links") ? $(".links").textContent : "";
      r.readSummary = $(".read summary").textContent;
      r.readItems = $$(".read li").map((x) => x.textContent);
      r.meta = $(".meta").textContent;
      r.askEnabled = !$(".ask-btn").disabled && !$(".ask-input").disabled;
      r.copyShown = shown(".actions .ghost");
      const log = await serverLog();
      r.gh = log.gh;
      r.request = log.messages[0] && { headers: log.messages[0].headers, body: log.messages[0].body };
      $(".panel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await sleep(30);
      r.closedByEscape = !shown(".panel") && shown(".fab");
      r.focusAfterClose = etr().root.activeElement && etr().root.activeElement.className;
    },

    async cached() {
      await ready();
      await explainAndWait();
      const first = await serverLog();
      $(".close").click();
      await sleep(30);
      $(".fab").click();
      await until(done);
      const second = await serverLog();
      r.meta = $(".meta").textContent;
      r.links = $$(".doc a.path").length;
      r.missing = $$(".doc .missing").length;
      r.readItems = $$(".read li").length;
      r.headings = $$(".doc h3").length;
      r.newCalls = { gh: second.gh.length - first.gh.length, api: second.messages.length - first.messages.length };
      r.askEnabled = !$(".ask-btn").disabled;
    },

    async again() {
      await ready();
      await explainAndWait();
      $$(".actions .ghost")[1].click();
      r.clearedOnAgain = $(".doc").children.length === 0 && $(".meta").textContent === "" && $$(".actions .ghost")[1].disabled;
      await until(done);
      const log = await serverLog();
      r.requests = log.messages.length;
      r.secondHitCache = log.messages[1] && log.messages[1].cacheHit;
      r.meta = $(".meta").textContent;
      r.headings = $$(".doc h3").length;
    },

    async ask() {
      await ready();
      await explainAndWait();
      // A second question sent while the first is still running is ignored.
      const asking = ask("  Where is auth handled? ");
      $(".ask-input").value = "Sent too soon";
      $(".ask").requestSubmit();
      r.itemsWhileBusy = $$(".qa-item").length;
      const first = await asking;
      r.question = first.querySelector(".q").textContent;
      r.answer = first.querySelector(".answer").textContent;
      r.answerLinks = [...first.querySelectorAll("a.path")].map((a) => a.getAttribute("href"));
      r.answerMeta = first.querySelector(".answer-meta").textContent;
      r.inputCleared = $(".ask-input").value === "";
      r.history = etr().history.length;
      await ask("And the database?");
      const log = await serverLog();
      const last = log.messages[log.messages.length - 1];
      r.secondAsk = last.body.messages[0].content[1].text;
      r.cacheHits = log.messages.map((m) => !!m.cacheHit);
      r.items = $$(".qa-item").length;
      r.ghCalls = log.gh.length;
      $(".ask-input").value = "   ";
      $(".ask").requestSubmit();
      await sleep(50);
      r.blankAsked = $$(".qa-item").length !== 2;
    },

    async html() {
      await ready();
      await explainAndWait();
      r.imgs = $$("img").length + document.querySelectorAll("img").length;
      r.scripts = $$("script").length;
      r.pwned = window.__pwned === 1;
      r.shownAsText = $(".doc p").textContent.includes('<img src=x onerror="window.__pwned=1">') && $(".doc p code").textContent === "<script>alert(1)</script>";
    },

    async present() {
      await sleep(300);
      r.button = shown(".fab");
      r.page = etr().page && etr().page.title;
    },

    async spa() {
      await sleep(300);
      r.onIssues = shown(".fab");
      history.pushState(null, "", "/demo/tiny-shop");
      await until(() => shown(".fab"), 2000);
      r.afterPushToHome = shown(".fab");
      history.pushState(null, "", "/demo/tiny-shop/blob/main/README.md");
      await until(() => !shown(".fab"), 2000);
      r.afterPushToFile = shown(".fab");
      history.pushState(null, "", "/demo/tiny-shop/tree/main/src");
      await until(() => shown(".fab"), 2000);
      r.afterPushToFolder = shown(".fab");
    },

    async error() {
      await ready();
      await explainAndWait();
      await until(() => shown(".body > .error"), 3000);
      r.error = errorText();
      r.action = $(".body > .error button") ? $(".body > .error button").textContent : "";
      r.partial = etr().walk && etr().walk.text;
      if ($(".body > .error button")) {
        $(".body > .error button").click();
        await sleep(50);
      }
      r.optionsOpened = chrome.__log.optionsOpened;
      const log = await serverLog();
      r.apiCalls = log.messages.length;
      r.ghCalls = log.gh.length;
      r.againEnabled = !$$(".actions .ghost")[1].disabled;
      r.askEnabled = !$(".ask-btn").disabled;
    },

    async cutoff() {
      await ready();
      await explainAndWait();
      r.meta = $(".meta").textContent;
    },

    async close() {
      await ready();
      $(".fab").click();
      await until(() => $(".doc").children.length > 0);
      r.gotFirstChunk = $(".doc").children.length > 0;
      $(".close").click();
      r.panelHidden = !shown(".panel");
      await until(() => false, 400);
      r.aborted = (await serverLog()).aborted;
    },

    async strict() {
      await ready();
      await explainAndWait();
      r.headings = $$(".doc h3").length;
      r.links = $$(".doc a.path").length;
      r.styled = getComputedStyle($(".panel")).position;
    }
  };

  // Screenshot scenes. Headless screenshots ignore scrolling, so a scene
  // hides what's above the part it wants to show.
  const shots = {
    async walkthrough() {
      await ready();
      await explainAndWait();
      $(".read").open = false;
    },
    async ask() {
      await ready();
      await explainAndWait();
      const blocks = [...$(".doc").children];
      const start = blocks.findIndex((b) => b.textContent.includes("Where to start"));
      blocks.slice(0, start).forEach((b) => (b.hidden = true));
      blocks.slice(start + 2).forEach((b) => (b.hidden = true));
      $(".read").hidden = true;
      await ask("Where is auth handled?");
      $(".ask-input").value = "How do I add a new product route?";
    },
    async button() {
      await ready();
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
    pre.id = "etr-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  })();
})();
