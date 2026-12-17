// Plays one scenario on the demo feed and writes what happened into
// <pre id="lcm-results"> for test/run.mjs. #shot=... just sets up a screenshot.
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
  const pause = (ms) => until(() => false, ms);
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => r.errors.push(String(e.reason && (e.reason.stack || e.reason))));

  const lcm = () => window.__lcm;
  const log = () => fetch("/__log").then((res) => res.json());
  const entry = (id) => lcm() && [...lcm().posts.values()].find((e) => e.post.dataset.urn === `urn:li:activity:${id}`);
  const $ = (id, sel) => entry(id).root.querySelector(sel);
  const pill = (id) => entry(id).pill.textContent;
  const status = (id) => entry(id) && entry(id).status;
  const settled = (id) => ["done", "error"].includes(status(id));
  const ready = (n = 7) => until(() => lcm() && lcm().posts.size >= n);

  // Everything the meter shows for a post (or the right-click card).
  function readView(root) {
    const t = (sel) => (root.querySelector(sel) ? root.querySelector(sel).textContent : null);
    const meter = root.querySelector(".meter");
    return {
      num: t(".num"),
      label: t(".label"),
      verdict: t(".verdict"),
      tropes: [...root.querySelectorAll(".tropes li")].map((li) => ({ name: li.querySelector("strong").textContent, quote: li.querySelector("q").textContent })),
      translation: t(".translation"),
      meta: t(".meta"),
      kind: t(".kind"),
      error: t(".error"),
      actions: [...root.querySelectorAll(".actions button")].map((b) => b.textContent),
      now: meter && meter.getAttribute("aria-valuenow"),
      left: root.querySelector(".needle") && root.querySelector(".needle").style.left
    };
  }
  const view = (id) => ({ pill: pill(id), expanded: entry(id).pill.getAttribute("aria-expanded"), hidden: entry(id).panel.hidden, ...readView(entry(id).panel) });
  async function score(id) {
    entry(id).pill.click();
    await until(() => settled(id), 15000);
    return view(id);
  }
  const lastSent = async () => {
    const m = (await log()).messages;
    return m.length ? m[m.length - 1].body.messages[0].content : null;
  };
  function select(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  const rightClick = (text) => chrome.__fire("contextMenus.onClicked", { menuItemId: "lcm-check", selectionText: text }, { id: 7 });

  const scenarios = {
    async basic() {
      await ready();
      r.pills = lcm().posts.size;
      r.photoPill = !!entry("7008");
      r.hostsInComments = document.querySelectorAll(".comments-comment-entity .lcm-host").length;
      r.hostsInQuoted = document.querySelectorAll(".feed-shared-update-v2__update-content-wrapper .lcm-host").length;
      r.firstPill = pill("7001");
      entry("7001").pill.click();
      r.loading = pill("7001");
      await until(() => settled("7001"), 15000);
      r.humbled = view("7001");
      r.sentHumbled = await lastSent();
      const postText = entry("7001").post.textContent;
      r.quotesInPost = r.humbled.tropes.every((t) => postText.includes(t.quote));
      entry("7001").pill.click();
      r.collapsed = { expanded: entry("7001").pill.getAttribute("aria-expanded"), hidden: entry("7001").panel.hidden, pill: pill("7001") };
      entry("7001").pill.click();
      r.reopened = { expanded: entry("7001").pill.getAttribute("aria-expanded"), hidden: entry("7001").panel.hidden };
      r.taxi = await score("7002");
      r.plain = await score("7003");
      r.repost = await score("7004");
      r.sentRepost = await lastSent();
      r.sensitive = await score("7005");
      const before = (await log()).messages.length;
      entry("7006").pill.click();
      await tick();
      r.short = view("7006");
      r.requestsAfterShort = (await log()).messages.length - before;
      r.requests = (await log()).messages.length;
      r.postClicks = window.__postClicks;
    },

    async cache() {
      await ready();
      await score("7001");
      window.__lcmStop();
      r.hostsAfterStop = document.querySelectorAll(".lcm-host").length;
      const s = document.createElement("script");
      s.src = "/__ext/content.js";
      document.body.append(s);
      await until(() => entry("7001"));
      r.again = await score("7001");
      r.requests = (await log()).messages.length;
    },

    async auto() {
      await ready();
      // A post that's only scrolled past doesn't count.
      entry("7005").post.scrollIntoView();
      await pause(300);
      scrollTo(0, 0);
      await until(() => settled("7001"), 15000);
      await pause(3000);
      r.before = [...lcm().posts.values()].filter((e) => e.status !== "idle").map((e) => e.post.dataset.urn.slice(-4));
      r.panelsOpen = [...lcm().posts.values()].filter((e) => !e.panel.hidden).length;
      r.pill7001 = pill("7001");
      r.passedBy = status("7005");
      scrollTo(0, document.body.scrollHeight);
      await pause(4000);
      for (const id of ["7003", "7004", "7005", "7007"]) {
        entry(id).post.scrollIntoView({ block: "center" });
        await until(() => settled(id), 8000);
      }
      r.after = [...lcm().posts.values()].filter((e) => e.status !== "idle").map((e) => e.post.dataset.urn.slice(-4)).sort();
      r.short = status("7006");
      const l = await log();
      r.maxActive = l.maxActive;
      r.requests = l.messages.length;
    },

    async more() {
      await ready();
      window.__addPosts();
      await ready(9);
      r.size = lcm().posts.size;
      r.added = await score("7101");
    },

    async rerender() {
      await ready();
      await score("7001");
      r.before = pill("7001");
      window.__rerender("7001");
      await until(() => entry("7001").host.isConnected && entry("7001").textEl.isConnected);
      await pause(200);
      r.after = { pill: pill("7001"), connected: entry("7001").host.isConnected, hosts: entry("7001").post.querySelectorAll(".lcm-host").length };
    },

    async selection() {
      await ready();
      const el = document.getElementById("unknown");
      select(el);
      rightClick(el.textContent.replace(/\s+/g, " "));
      await until(() => lcm().floating && lcm().floating.root.querySelector(".num, .error"), 15000);
      const card = lcm().floating.root;
      r.card = { title: card.querySelector("h2").textContent, ...readView(card), focus: card.activeElement && card.activeElement.className };
      r.sent = await lastSent();
      card.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      r.closedByEscape = !lcm().floating.host.isConnected;
      const before = (await log()).messages.length;
      const range = document.createRange();
      range.setStart(el.firstChild, 0);
      range.setEnd(el.firstChild, 9); // "Big news!"
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      rightClick("Big news!");
      await until(() => lcm().floating.root.querySelector(".error"));
      r.shortError = lcm().floating.root.querySelector(".error").textContent;
      r.requestsForShort = (await log()).messages.length - before;
    },

    async error() {
      await ready();
      r.view = await score("7001");
      const settings = [...entry("7001").panel.querySelectorAll(".actions button")].find((b) => b.textContent === "Open settings");
      if (settings) settings.click();
      await tick();
      r.optionsOpened = chrome.__log.optionsOpened;
      r.requests = (await log()).messages.length;
    },

    async html() {
      await ready();
      r.view = await score("7001");
      r.imgs = entry("7001").root.querySelectorAll("img").length;
      await score("7007");
      r.sent = await lastSent();
      r.pwned = window.__pwned === 1;
    },

    async strictpage() {
      await ready();
      r.view = await score("7001");
    }
  };

  // Screenshot scenes.
  const shots = {
    async meter() {
      await ready();
      await score("7001");
      entry("7001").pill.blur();
    },
    // Headless screenshots don't follow scrolling, so posts are hidden instead.
    async feed() {
      await ready();
      entry("7001").post.style.display = "none";
      for (const id of ["7002", "7003", "7004", "7005"]) {
        await score(id);
        entry(id).pill.click(); // folded: just the pill
        entry(id).pill.blur();
      }
    },
    async selection() {
      await ready();
      for (const p of document.querySelectorAll(".feed-shared-update-v2")) p.style.display = "none";
      const el = document.getElementById("unknown");
      select(el);
      rightClick(el.textContent);
      await until(() => lcm().floating && lcm().floating.root.querySelector(".num"), 15000);
      lcm().floating.root.activeElement && lcm().floating.root.activeElement.blur();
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
    pre.id = "lcm-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  })();
})();
