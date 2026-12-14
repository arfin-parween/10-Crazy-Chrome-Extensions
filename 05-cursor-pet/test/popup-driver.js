// Popup tests: a fake chrome with some stats for today, then clicks through
// every control and writes what got saved into <pre id="cp-results">.
// #shot=1 just shows the popup for a screenshot.
(() => {
  const d = new Date();
  const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  window.chrome = makeFakeChrome({
    sync: { cpSettings: { pet: "billi" } },
    // 49,140 px is 13.0 m
    local: { cpStats: { date: today, px: 49140, naps: 2, pets: 7 } },
    tabs: [{ id: 1, url: "https://www.example.com/news", active: true }]
  });

  const q = new URLSearchParams(location.hash.slice(1));
  if (q.get("shot")) return;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const saved = async () => (await chrome.storage.sync.get("cpSettings")).cpSettings;
  const pressed = () => [...$("pets").children].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.pet);
  const choose = (id, value) => {
    $(id).value = value;
    $(id).dispatchEvent(new Event("change"));
  };
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));

  window.addEventListener("load", async () => {
    try {
      await sleep(100);
      r.pets = [...$("pets").children].map((b) => b.textContent).join();
      r.pressed = pressed().join();
      r.stats = $("stats").textContent;
      r.hideLabel = $("hide-label").textContent;
      r.hideShown = !$("hide-row").hidden;

      $("pets").children[1].click();
      await sleep(100);
      r.savedPet = (await saved()).pet;
      r.pressedAfter = pressed().join();
      r.statsAfter = $("stats").textContent;

      choose("speed", "zoomies");
      await sleep(100);
      choose("size", "large");
      await sleep(100);
      choose("sleepAfter", "60");
      await sleep(100);
      const s1 = await saved();
      r.savedSpeed = s1.speed;
      r.savedSize = s1.size;
      r.savedSleep = s1.sleepAfter;
      r.keptPet = s1.pet;

      $("hide").click();
      await sleep(100);
      r.paused = (await saved()).pausedSites;
      $("hide").click();
      await sleep(100);
      r.unpaused = (await saved()).pausedSites;

      $("enabled").click();
      await sleep(100);
      r.enabled = (await saved()).enabled;
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "cp-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  });
})();
