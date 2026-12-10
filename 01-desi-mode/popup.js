const DEFAULTS = { enabled: true, spice: "mild", pausedSites: [] };

const $ = (id) => document.getElementById(id);
const enabledBox = $("enabled");
const pausedBox = $("paused");
const siteRow = $("site-row");
const countEl = $("count");
const spiceInputs = document.querySelectorAll('input[name="spice"]');

let settings = { ...DEFAULTS };
let host = null;
let tabId = null;

function render() {
  enabledBox.checked = settings.enabled;
  spiceInputs.forEach((r) => (r.checked = r.value === settings.spice));
  pausedBox.checked = host ? settings.pausedSites.includes(host) : false;
  siteRow.classList.toggle("disabled", !host || !settings.enabled);
  document.querySelector(".spice").classList.toggle("disabled", !settings.enabled);
}

function save(patch) {
  settings = { ...settings, ...patch };
  chrome.storage.sync.set(patch);
  render();
  setTimeout(refreshCount, 400); // give the page a moment to re-swap
}

function refreshCount() {
  if (tabId === null) return;
  chrome.tabs.sendMessage(tabId, { type: "desi-get-count" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      countEl.textContent = "Is page pe Desi Mode nahi chalta 🙏";
      return;
    }
    countEl.innerHTML = res.count
      ? `<b>${res.count}</b> words desi-fied on this page`
      : "Is page pe sab already desi hai 😎";
  });
}

enabledBox.addEventListener("change", () => save({ enabled: enabledBox.checked }));
spiceInputs.forEach((r) => r.addEventListener("change", () => save({ spice: r.value })));
pausedBox.addEventListener("change", () => {
  const set = new Set(settings.pausedSites);
  pausedBox.checked ? set.add(host) : set.delete(host);
  save({ pausedSites: [...set] });
});

chrome.storage.sync.get(DEFAULTS, (stored) => {
  settings = { ...DEFAULTS, ...stored };
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (tab) {
      tabId = tab.id;
      try {
        const url = new URL(tab.url);
        if (url.protocol.startsWith("http")) host = url.hostname;
      } catch (_) {}
    }
    $("host").textContent = host || "this site";
    render();
    refreshCount();
  });
});
