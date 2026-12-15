const $ = (id) => document.getElementById(id);
let settings = ExamCore.settings();

function radio(group, value, ...label) {
  const input = document.createElement("input");
  input.type = "radio";
  input.name = group;
  input.value = String(value);
  const el = document.createElement("label");
  el.append(input, " ", ...label);
  $(group === "model" ? "models" : group).append(el);
}
for (const m of YEM_EVERY) radio("every", m, `Every ${m} minutes`);
for (const n of YEM_COUNTS) radio("count", n, `${n} questions`);
for (const [id, text] of Object.entries(YEM_MODES)) {
  const [name, rest] = text.split(": ");
  const strong = document.createElement("strong");
  strong.textContent = name;
  const span = document.createElement("span"); // one flex item, so no gap before the colon
  span.append(strong, `: ${rest}`);
  radio("mode", id, span);
}
for (const [id, name] of Object.entries(YEM_LANGUAGES)) radio("language", id, name);
for (const [id, m] of Object.entries(YEM_MODELS)) {
  const name = document.createElement("strong");
  name.textContent = m.name;
  const price = document.createElement("span");
  price.className = "price";
  price.textContent = `$${m.input} in / $${m.output} out per million tokens`;
  radio("model", id, name, price);
}

function status(text, kind = "") {
  $("key-status").textContent = text;
  $("key-status").dataset.kind = kind;
}

async function load() {
  const [{ yemKey }, { yemSettings }] = await Promise.all([chrome.storage.local.get("yemKey"), chrome.storage.sync.get("yemSettings")]);
  settings = ExamCore.settings(yemSettings);
  for (const name of ["model", "every", "count", "mode", "language"]) {
    for (const r of document.getElementsByName(name)) r.checked = r.value === String(settings[name]);
  }
  $("auto").checked = settings.auto;
  if (yemKey) {
    $("key").value = yemKey;
    status("A key is saved.", "ok");
  } else {
    status("No key yet. Quizzes need one.", "warn");
  }
  $("forget").hidden = !yemKey;
}

const KEY_ERRORS = {
  "bad-key": "Anthropic didn't accept this key. Check that you copied all of it.",
  forbidden: "This key works, but it can't use Claude models. Check its workspace in the Console.",
  offline: "Couldn't reach Anthropic to check the key. It's saved anyway.",
  "rate-limit": "Anthropic is rate-limiting this key right now. It's saved anyway."
};

$("save").addEventListener("click", async () => {
  const key = $("key").value.trim();
  if (!key) return status("Paste a key first.", "warn");
  $("save").disabled = true;
  status("Checking the key with Anthropic…");
  const res = await chrome.runtime.sendMessage({ type: "yem-check-key", key });
  $("save").disabled = false;
  if (res && res.ok) {
    await chrome.storage.local.set({ yemKey: key });
    $("forget").hidden = false;
    return status("Saved. The key works. Open a tutorial on YouTube and click 🎓 Exam Mode.", "ok");
  }
  const code = res && res.code;
  if (code === "offline" || code === "rate-limit") {
    await chrome.storage.local.set({ yemKey: key });
    $("forget").hidden = false;
    return status(KEY_ERRORS[code], "warn");
  }
  status(KEY_ERRORS[code] || `Anthropic said: ${(res && res.detail) || "unknown error"}`, "bad");
});

$("forget").addEventListener("click", async () => {
  await chrome.storage.local.remove("yemKey");
  $("key").value = "";
  $("forget").hidden = true;
  status("Key removed from this browser.", "warn");
});

$("show").addEventListener("click", () => {
  const showing = $("key").type === "text";
  $("key").type = showing ? "password" : "text";
  $("show").textContent = showing ? "Show" : "Hide";
  $("show").setAttribute("aria-pressed", String(!showing));
});

document.addEventListener("change", (e) => {
  const { name, value, id } = e.target;
  if (id === "auto") settings = { ...settings, auto: e.target.checked };
  else if (["model", "mode", "language"].includes(name)) settings = { ...settings, [name]: value };
  else if (["every", "count"].includes(name)) settings = { ...settings, [name]: Number(value) };
  else return;
  chrome.storage.sync.set({ yemSettings: settings });
});

load();
