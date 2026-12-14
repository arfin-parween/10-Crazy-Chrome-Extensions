const $ = (id) => document.getElementById(id);
let settings = RoastCore.settings();

// One radio per model, with its price.
for (const [id, m] of Object.entries(RMC_MODELS)) {
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "model";
  input.value = id;
  const name = document.createElement("strong");
  name.textContent = m.name;
  const price = document.createElement("span");
  price.className = "price";
  price.textContent = `$${m.input} in / $${m.output} out per million tokens`;
  const label = document.createElement("label");
  label.append(input, " ", name, price);
  $("models").append(label);
}

function status(text, kind = "") {
  $("key-status").textContent = text;
  $("key-status").dataset.kind = kind;
}

async function load() {
  const [{ rmcKey }, { rmcSettings }] = await Promise.all([chrome.storage.local.get("rmcKey"), chrome.storage.sync.get("rmcSettings")]);
  settings = RoastCore.settings(rmcSettings);
  for (const name of ["model", "heat", "language"]) {
    for (const r of document.getElementsByName(name)) r.checked = r.value === settings[name];
  }
  if (rmcKey) {
    $("key").value = rmcKey;
    status("A key is saved.", "ok");
  } else {
    status("No key yet. Roasts need one.", "warn");
  }
  $("forget").hidden = !rmcKey;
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
  const res = await chrome.runtime.sendMessage({ type: "rmc-check-key", key });
  $("save").disabled = false;
  if (res && res.ok) {
    await chrome.storage.local.set({ rmcKey: key });
    $("forget").hidden = false;
    return status("Saved. The key works. Go roast something on GitHub.", "ok");
  }
  const code = res && res.code;
  if (code === "offline" || code === "rate-limit") {
    await chrome.storage.local.set({ rmcKey: key });
    $("forget").hidden = false;
    return status(KEY_ERRORS[code], "warn");
  }
  status(KEY_ERRORS[code] || `Anthropic said: ${(res && res.detail) || "unknown error"}`, "bad");
});

$("forget").addEventListener("click", async () => {
  await chrome.storage.local.remove("rmcKey");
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
  if (!["model", "heat", "language"].includes(name)) return;
  settings = { ...settings, [name]: value };
  chrome.storage.sync.set({ rmcSettings: settings });
});

load();
