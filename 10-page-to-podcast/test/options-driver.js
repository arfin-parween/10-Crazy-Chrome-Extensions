// Clicks through the real options page (with the real background in the same
// page) and writes what happened into <pre id="ptp-results">.
(() => {
  const q = new URLSearchParams(location.search);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return true;
      await sleep(40);
    }
    return false;
  }
  const $ = (id) => document.getElementById(id);
  const checked = (name) => (document.querySelector(`input[name=${name}]:checked`) || {}).value;
  const status = () => $("key-status").textContent;
  const r = { errors: [] };
  addEventListener("error", (e) => r.errors.push(String(e.message)));

  async function save(key) {
    $("key").value = key;
    $("save").click();
    await until(() => !$("save").disabled && !status().startsWith("Checking"));
    await sleep(50);
    return { status: status(), kind: $("key-status").dataset.kind, stored: chrome.__areas.local.ptpKey || null };
  }

  window.addEventListener("load", async () => {
    if (q.get("shot")) return;
    try {
      await until(() => status() !== "");
      r.models = [...document.getElementsByName("model")].map((x) => x.closest("label").textContent);
      r.lengths = [...document.getElementsByName("length")].map((x) => x.closest("label").textContent.trim());
      r.languages = [...document.getElementsByName("language")].map((x) => x.closest("label").textContent.trim());
      r.defaults = [checked("model"), checked("language"), checked("length")].join();
      r.noKeyStatus = status();
      r.forgetHidden = $("forget").hidden;

      r.empty = await save("  ");
      r.bad = await save("sk-ant-test-bad");
      r.good = await save("sk-ant-test-ok");
      r.forgetShown = !$("forget").hidden;

      document.querySelector("input[name=model][value=claude-haiku-5-5]").click();
      document.querySelector("input[name=language][value=english]").click();
      document.querySelector("input[name=length][value=long]").click();
      await sleep(100);
      r.savedSettings = chrome.__areas.sync.ptpSettings;

      $("show").click();
      r.shownType = $("key").type;
      r.showPressed = $("show").getAttribute("aria-pressed");
      $("show").click();
      r.hiddenType = $("key").type;

      $("forget").click();
      await sleep(100);
      r.afterForget = { status: status(), stored: chrome.__areas.local.ptpKey || null, field: $("key").value };
      r.checks = (await (await fetch("/__log")).json()).models.map((m) => m.key);
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "ptp-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  });
})();
