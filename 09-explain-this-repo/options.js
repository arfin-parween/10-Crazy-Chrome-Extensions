const $ = (id) => document.getElementById(id);
let settings = RepoCore.settings();

function radio(group, value, ...label) {
  const input = document.createElement("input");
  input.type = "radio";
  input.name = group;
  input.value = String(value);
  const el = document.createElement("label");
  el.append(input, " ", ...label);
  $(group === "model" ? "models" : group).append(el);
}
for (const [id, name] of Object.entries(ETR_AUDIENCES)) radio("audience", id, name);
for (const [id, name] of Object.entries(ETR_LANGUAGES)) radio("language", id, name);
for (const [id, m] of Object.entries(ETR_MODELS)) {
  const name = document.createElement("strong");
  name.textContent = m.name;
  const price = document.createElement("span");
  price.className = "price";
  const usd = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
  price.textContent = `${usd(m.input)} in / ${usd(m.output)} out per million tokens`;
  radio("model", id, name, price);
}

function status(text, kind = "") {
  $("key-status").textContent = text;
  $("key-status").dataset.kind = kind;
}

async function load() {
  const [{ etrKey }, { etrSettings }] = await Promise.all([chrome.storage.local.get("etrKey"), chrome.storage.sync.get("etrSettings")]);
  settings = RepoCore.settings(etrSettings);
  for (const name of ["model", "audience", "language"]) {
    for (const r of document.getElementsByName(name)) r.checked = r.value === String(settings[name]);
  }
  if (etrKey) {
    $("key").value = etrKey;
    status("A key is saved.", "ok");
  } else {
    status("No key yet. Walkthroughs need one.", "warn");
  }
  $("forget").hidden = !etrKey;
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
  const res = await chrome.runtime.sendMessage({ type: "etr-check-key", key });
  $("save").disabled = false;
  if (res && res.ok) {
    await chrome.storage.local.set({ etrKey: key });
    $("forget").hidden = false;
    return status("Saved. The key works. Open any repo on GitHub and click 🗺 Explain this repo.", "ok");
  }
  const code = res && res.code;
  if (code === "offline" || code === "rate-limit") {
    await chrome.storage.local.set({ etrKey: key });
    $("forget").hidden = false;
    return status(KEY_ERRORS[code], "warn");
  }
  status(KEY_ERRORS[code] || `Anthropic said: ${(res && res.detail) || "unknown error"}`, "bad");
});

$("forget").addEventListener("click", async () => {
  await chrome.storage.local.remove("etrKey");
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
  const { name, value } = e.target;
  if (!["model", "audience", "language"].includes(name)) return;
  settings = { ...settings, [name]: value };
  chrome.storage.sync.set({ etrSettings: settings });
});

load();
