// Clicks through the real options page (with the real background in the same
// page) and writes what happened into <pre id="yem-results">.
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const tick = () => fetch("/__tick").then((res) => res.text());
  async function until(fn, ms = 5000) {
    for (let i = 0; i < ms / 10; i++) {
      if (fn()) return true;
      await tick();
    }
    return fn();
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
    await tick();
    return { status: status(), kind: $("key-status").dataset.kind, stored: chrome.__areas.local.yemKey || null };
  }

  window.addEventListener("load", async () => {
    if (q.get("shot")) return;
    try {
      await until(() => status() !== "");
      r.groups = Object.fromEntries(["every", "count", "mode", "model", "language"].map((n) => [n, [...document.getElementsByName(n)].map((x) => x.closest("label").textContent.trim())]));
      r.defaults = ["model", "every", "count", "mode", "language"].map(checked).join() + "," + $("auto").checked;
      r.noKeyStatus = status();
      r.forgetHidden = $("forget").hidden;

      r.empty = await save("  ");
      r.bad = await save("sk-ant-test-bad");
      r.good = await save("sk-ant-test-ok");
      r.forgetShown = !$("forget").hidden;

      document.querySelector("input[name=every][value='10']").click();
      document.querySelector("input[name=count][value='5']").click();
      document.querySelector("input[name=mode][value=strict]").click();
      document.querySelector("input[name=model][value=claude-haiku-5-5]").click();
      document.querySelector("input[name=language][value=hinglish]").click();
      $("auto").click();
      await tick();
      r.savedSettings = chrome.__areas.sync.yemSettings;

      $("show").click();
      r.shownType = $("key").type;
      r.showPressed = $("show").getAttribute("aria-pressed");
      $("show").click();
      r.hiddenType = $("key").type;

      $("forget").click();
      await tick();
      r.afterForget = { status: status(), stored: chrome.__areas.local.yemKey || null, field: $("key").value };
      r.checks = (await (await fetch("/__log")).json()).models.map((m) => m.key);
    } catch (e) {
      r.errors.push(String((e && e.stack) || e));
    }
    const pre = document.createElement("pre");
    pre.id = "yem-results";
    pre.textContent = JSON.stringify(r);
    document.body.append(pre);
  });
})();
