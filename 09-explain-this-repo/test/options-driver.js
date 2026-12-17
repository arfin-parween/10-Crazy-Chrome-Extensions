// Clicks through the real options page (with the real background in the same
// page) and writes what happened into <pre id="etr-results">.
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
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
    return { status: status(), kind: $("key-status").dataset.kind, stored: chrome.__areas.local.etrKey || null };
  }

  window.addEventListener("load", async () => {
    if (q.get("shot")) return;
    try {
      await until(() => status() !== "");
      r.models = [...document.getElementsByName("model")].map((x) => x.closest("label").textContent);
      r.audiences = [...document.getElementsByName("audience")].map((x) => x.closest("label").textContent.trim());
      r.languages = [...document.getElementsByName("language")].map((x) => x.closest("label").textContent.trim());
      r.defaults = [checked("model"), checked("audience"), checked("language")].join();
      r.noKeyStatus = status();
      r.forgetHidden = $("forget").hidden;

      r.empty = await save("  ");
      r.bad = await save("sk-ant-test-bad");
      r.good = await save("sk-ant-test-ok");
      r.forgetShown = !$("forget").hidden;

      document.querySelector("input[name=model][value=claude-haiku-5-5]").click();
      document.querySelector("input[name=audience][value=beginner]").click();
      document.querySelector("input[name=language][value=hinglish]").click();
      await sleep(100);
      r.savedSettings = chrome.__areas.sync.etrSettings;

      $("show").click();
      r.shownType = $("key").type;
      r.showPressed = $("show").getAttribute("aria-pressed");
      $("show").click();
      r.hiddenType = $("key").type;

      $("forget").click();
      await sleep(100);
      r.afterForget = { status: status(), stored: chrome.__areas.local.etrKey || null, field: $("key").value };
      r.checks = (await (await fetch("/__log")).json()).models.map((m) => m.key);
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "etr-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  });
})();
