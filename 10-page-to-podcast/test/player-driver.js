// Plays one scenario on the real player page (real background, real SDK,
// mock API, fake speech engine) and writes what happened into
// <pre id="ptp-results"> for test/pages.mjs. ?shot=... only sets up a screenshot.
(() => {
  const q = new URLSearchParams(location.search);
  // Headless Chrome runs on virtual time, which races ahead while a stream is
  // still arriving over the real network. So waits are paced by a real round
  // trip to the mock (it answers /__tick after ~10 real ms), not by the clock.
  const tick = () => fetch("/__tick").then((res) => res.text());
  const sleep = async (n) => {
    for (let i = 0; i < n; i++) await tick();
  };
  async function until(fn, n = 1500) {
    for (let i = 0; i < n; i++) {
      if (fn()) return true;
      await tick();
    }
    return fn();
  }
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => r.errors.push(String(e.reason && (e.reason.stack || e.reason))));

  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const ptp = () => window.__ptp;
  const done = () => ptp().ep.done;
  const spoken = () => window.__spoken;
  const serverLog = () => fetch("/__log").then((res) => res.json());
  const lineTexts = () => ptp().ep.lines.map((l) => l.text);
  const problem = () => ($("problem").hidden ? "" : $("problem-text").textContent);
  const key = (k) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  const pick = (id, value) => {
    $(id).value = value;
    $(id).dispatchEvent(new Event("change", { bubbles: true }));
  };
  // What a line sounded like: the pieces spoken for it, joined.
  const lineStarts = (i) => spoken().findIndex((s) => lineTexts()[i].startsWith(s.text));

  function watch() {
    const seen = { statuses: [], playableWhileStreaming: false };
    new MutationObserver(() => {
      const s = $("status").textContent;
      if (seen.statuses[seen.statuses.length - 1] !== s) seen.statuses.push(s);
    }).observe($("status"), { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => {
      if (!done() && !$("play").disabled) seen.playableWhileStreaming = true;
    }).observe($("play"), { attributes: true });
    return seen;
  }

  async function basics() {
    const log = await serverLog();
    r.apiCalls = log.messages.length;
    r.request = log.messages[0] ? { headers: log.messages[0].headers, body: log.messages[0].body } : null;
    r.title = $("title").textContent;
    r.docTitle = document.title;
    r.source = $("source").textContent;
    r.sourceHref = ($("source").querySelector("a") || {}).href || "";
    r.lines = $$("#script .line").length;
    r.names = $$("#script .line .name").slice(0, 2).map((n) => n.textContent);
    r.sides = $$("#script .line").slice(0, 4).map((l) => (l.classList.contains("b") ? "b" : "a")).join("");
    r.status = $("status").textContent;
    r.footerShown = !$("footer").hidden;
    r.cost = $("cost").textContent;
    r.playText = $("play").textContent;
    r.problem = problem();
    r.settingsShown = !$("problem-settings").hidden;
    r.retryShown = !$("problem-retry").hidden;
    r.voiceNote = $("voice-note").textContent;
    r.voicesOpen = $("voices").open;
    r.voiceOptions = $("voice-a").options.length;
    r.namesInPicker = [$("name-a").textContent, $("name-b").textContent];
  }

  const scenarios = {
    // Press Play as soon as there's a line, and listen to the end.
    async play() {
      const seen = watch();
      await until(() => !$("play").disabled);
      r.linesWhenPlayable = ptp().ep.lines.length;
      r.doneWhenPlayable = done();
      $("play").click();
      await until(() => done() && !ptp().play.on, 3000);
      Object.assign(r, seen);
      await basics();
      r.spokenCount = spoken().length;
      // Every line, in order, whole: its pieces joined give back its text.
      const said = [];
      let k = 0;
      for (const text of lineTexts()) {
        let got = "";
        while (k < spoken().length && got.length < text.length) got += (got ? " " : "") + spoken()[k++].text;
        said.push(got === text);
      }
      r.everyLineSaid = said.every(Boolean) && k === spoken().length;
      r.voicesByLine = lineTexts().slice(0, 4).map((_, i) => spoken()[lineStarts(i)].voice);
      r.saidMarks = $$("#script .line.said").length;
      r.nowMarks = $$("#script .line.now").length;
      r.progress = $("progress").firstElementChild.style.width;
      r.firstLang = spoken()[0].lang;
    },

    // Pause, resume, jump, next, prev, speed, voice, keys, copy, download, again.
    async controls() {
      await until(() => done());
      await basics();
      r.readyStatus = $("status").textContent;
      $("play").click();
      await until(() => spoken().length >= 3);
      const cancelsBefore = window.__PTP_SYNTH__.cancels;
      $("play").click(); // pause
      r.paused = { text: $("play").textContent, at: ptp().play.at, on: ptp().play.on, cancelled: window.__PTP_SYNTH__.cancels > cancelsBefore, quiet: !window.__PTP_SYNTH__.speaking, status: $("status").textContent };
      const count = spoken().length;
      await sleep(30);
      r.silentWhilePaused = spoken().length === count;
      $("play").click(); // resume
      await until(() => spoken().length > count);
      r.resumedAtSameLine = lineTexts()[r.paused.at].startsWith(spoken()[count].text);

      let n = spoken().length;
      $$("#script .line")[5].click();
      await until(() => spoken().length > n);
      r.jumped = lineTexts()[5].startsWith(spoken()[n].text) && ptp().play.at === 5 && $$("#script .line")[5].classList.contains("now");
      r.ariaCurrent = $$("#script .line")[5].getAttribute("aria-current");

      n = spoken().length;
      $("next").click();
      await until(() => spoken().length > n);
      r.next = lineTexts()[6].startsWith(spoken()[n].text);
      n = spoken().length;
      $("prev").click();
      await until(() => spoken().length > n);
      r.prev = lineTexts()[5].startsWith(spoken()[n].text);

      n = spoken().length;
      pick("rate", "1.3");
      await until(() => spoken().length > n);
      r.rateUsed = spoken()[n].rate;

      pick("voice-b", "Microsoft Heera - English (India)");
      $$("#script .line")[1].click(); // a Kabir line
      n = spoken().length - 1;
      await until(() => spoken().some((s, i) => i > n && s.voice === "Microsoft Heera - English (India)"));
      r.voiceBUsed = spoken().slice(n).some((s) => s.voice === "Microsoft Heera - English (India)");

      key(" ");
      r.spacePaused = !ptp().play.on;
      const at = ptp().play.at;
      key("ArrowRight");
      r.arrowMoved = ptp().play.at === at + 1;
      key("ArrowLeft");
      r.arrowBack = ptp().play.at === at;
      n = spoken().length;
      $$("#script .line")[2].focus();
      $$("#script .line")[2].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await until(() => spoken().length > n);
      r.enterOnLine = ptp().play.at === 2 && lineTexts()[2].startsWith(spoken()[n].text);
      $("play").click(); // pause
      // Saved once the page is quiet (storage answers on a later tick).
      await sleep(5);
      const saved = chrome.__areas.local.ptpPlayer || {};
      r.rateSaved = saved.rate;
      r.voiceSaved = saved.voiceB;

      $("copy").click();
      await until(() => window.__copied.length > 0);
      r.copied = window.__copied[0] || "";
      r.copyLabel = $("copy").textContent;
      $("download").click();
      const d = window.__downloads[0];
      r.downloadName = d && d.name;
      r.downloadSame = d ? (await (await fetch(d.href)).text()) === r.copied : false;

      $("again").click();
      r.clearedOnAgain = $$("#script .line").length === 0;
      await until(() => done() && (window.__ptp.ep.lines.length > 0 || problem()));
      r.callsAfterAgain = (await serverLog()).messages.length;
      r.linesAfterAgain = $$("#script .line").length;
    },

    // For debugging a scenario: what the page looks like a moment in.
    async peek() {
      await sleep(Number(q.get("ticks") || 100));
      await basics();
      r.ep = { text: ptp().ep.text.slice(0, 200), done: done(), lines: ptp().ep.lines.length };
      r.log = chrome.__log;
    },

    // The background goes away mid-episode (Chrome stopped the worker).
    async lost() {
      await until(() => ptp().ep.lines.length > 0 || /writing a/.test($("status").textContent));
      chrome.__ports[chrome.__ports.length - 1].disconnect();
      await until(() => problem() !== "");
      await basics();
    },

    async wait() {
      await until(() => done(), 3000);
      await sleep(5);
      await basics();
    },

    async voices() {
      await until(() => done());
      $("play").click();
      await until(() => spoken().length >= 4);
      $("play").click();
      await basics();
      r.firstTwo = [spoken()[lineStarts(0)], spoken()[lineStarts(1)]];
    },

    async error() {
      await until(() => problem() !== "", 3000);
      await sleep(5);
      await basics();
      if (r.settingsShown) {
        $("problem-settings").click();
        r.optionsOpened = chrome.__log.optionsOpened;
      }
    },

    async html() {
      await until(() => done());
      await basics();
      r.texts = $$("#script .bubble").map((b) => b.textContent);
      r.imgs = document.querySelectorAll("#script img, h1 img").length;
      r.scripts = document.querySelectorAll("#script script").length;
      r.pwned = !!window.__pwned;
    }
  };

  window.addEventListener("load", async () => {
    try {
      await until(() => ptp());
      const shot = q.get("shot");
      if (shot) {
        // Freeze the fake voice mid-line, so the picture shows a line playing.
        window.__PTP_SYNTH__.pump = function () {
          if (this.current || !this.queue.length) return;
          this.current = this.queue.shift();
        };
        await until(() => done());
        Element.prototype.scrollIntoView = () => {}; // keep the header in the picture
        if (shot === "playing") $$("#script .line")[3].click();
        if (shot === "voices") $("voices").open = true;
        document.activeElement && document.activeElement.blur();
        return;
      }
      await scenarios[q.get("run") || "play"]();
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "ptp-results";
    pre.hidden = true;
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  });
})();
