// Plays a test scenario on the graveyard page or the popup and writes what
// happened into <pre id="tg-results"> for test/run.mjs to read.
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const run = q.get("run");
  if (!run) return; // screenshots: just show the page
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));
  const log = chrome.__log;
  const input = (el, value, type = "input") => {
    el.value = value;
    el.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const stoneTitles = () => $$(".stone .title").map((e) => e.textContent);

  const scenarios = {
    async yard() {
      await sleep(300);
      r.count = $("#count").textContent;
      r.docTitle = document.title;
      r.stones = $$(".stone").length;
      r.groups = $$("h2").map((e) => e.textContent);
      r.firstTitle = stoneTitles()[0];
      r.epitaphs = $$(".epitaph").map((e) => e.textContent);
      r.firstDates = $(".dates").textContent;

      input($("#search"), "wiki");
      r.searchTitles = stoneTitles();
      input($("#search"), "zzzz");
      r.noMatch = $(".empty") && $(".empty").textContent;
      input($("#search"), "");
      r.afterClear = $$(".stone").length;

      const first = $(".stone");
      first.querySelector(".revive").click();
      r.rising = first.classList.contains("rising");
      r.disabledWhileLeaving = first.querySelector(".revive").disabled;
      await sleep(900);
      r.created = log.created.slice();
      r.afterRevive = stoneTitles();
      r.toast = $("#toast").textContent;
      r.revivedStat = chrome.__areas.local.tgStats.revived;
      r.badgeAfterRevive = log.badge;

      $(".stone .forget").click();
      await sleep(900);
      r.afterForget = $$(".stone").length;
      r.createdAfterForget = log.created.length;

      const all = $("#forget-all");
      all.click();
      r.armedText = all.textContent;
      r.afterOneClick = $$(".stone").length;
      all.click();
      await sleep(300);
      r.emptyText = $(".empty") && $(".empty").textContent;
      r.forgetAllHidden = all.hidden;
      r.badgeEnd = log.badge;
      r.countEnd = $("#count").textContent;
    },

    async empty() {
      await sleep(300);
      r.count = $("#count").textContent;
      r.emptyText = $(".empty") && $(".empty").textContent;
      r.forgetAllHidden = $("#forget-all").hidden;
      r.searchHidden = $("#search").hidden;
    },

    async xss() {
      await sleep(300);
      r.titleText = $(".title").textContent;
      r.titleHasElements = $(".title").children.length;
      r.pwned = window.__pwned || 0;
    },

    async fail() {
      await sleep(300);
      const before = $$(".stone").length;
      $(".stone .revive").click();
      await sleep(900);
      r.toast = $("#toast").textContent;
      r.kept = $$(".stone").length === before;
      r.buttonsBack = !$(".stone .revive").disabled;
      r.notRising = !$(".stone").classList.contains("rising");
    },

    async popup() {
      await sleep(300);
      r.openCount = $("#open-count").textContent;
      r.openLabel = $("#open").textContent;
      r.next = $$("#next li").map((li) => [...li.children].map((s) => s.textContent).join(" | "));
      r.spareHidden = $("#spare-row").hidden;
      r.spareLabel = $("#spare-label").textContent;
      r.after = $("#after").value;
      r.today = $("#today").textContent;

      $("#sweep").click();
      await sleep(500);
      r.sweepLabel = $("#sweep").textContent;
      r.removed = log.removed.slice();
      r.buriedTitles = (chrome.__areas.local.graveyard || []).map((s) => s.title);
      r.todayAfter = $("#today").textContent;

      $("#spare").checked = true;
      $("#spare").dispatchEvent(new Event("change"));
      await sleep(100);
      r.spared = chrome.__areas.sync.tgSettings.spared;
      input($("#after"), "1", "change");
      await sleep(100);
      r.afterSaved = chrome.__areas.sync.tgSettings.buryAfterMinutes;
      r.sparedKept = chrome.__areas.sync.tgSettings.spared;
      $("#enabled").checked = false;
      $("#enabled").dispatchEvent(new Event("change"));
      await sleep(200);
      r.nextWhenOff = $$("#next li").map((li) => li.textContent);

      window.close = () => (r.closed = true); // a real popup closes itself here
      $("#open").click();
      await sleep(200);
      r.openedUrl = log.created.length ? log.created[log.created.length - 1].url : null;
    }
  };

  (async () => {
    try {
      await scenarios[run]();
    } catch (e) {
      r.errors.push(String(e && e.stack || e));
    }
    const pre = document.createElement("pre");
    pre.id = "tg-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  })();
})();
