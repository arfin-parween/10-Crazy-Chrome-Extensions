const $ = (id) => document.getElementById(id);
const GRAVEYARD_URL = chrome.runtime.getURL("graveyard.html");
let settings = TabGraveyard.settings();
let activeHost = "";

function li(cls, ...parts) {
  const el = document.createElement("li");
  if (cls) el.className = cls;
  for (const [c, text] of parts) {
    const s = document.createElement("span");
    s.className = c;
    s.textContent = text;
    el.append(s);
  }
  return el;
}

async function refresh() {
  const now = Date.now();
  const [{ tgSettings }, local, tabs, [active]] = await Promise.all([
    chrome.storage.sync.get("tgSettings"),
    chrome.storage.local.get(["lastSeen", "graveyard", "tgStats"]),
    chrome.tabs.query({}),
    chrome.tabs.query({ active: true, currentWindow: true })
  ]);
  settings = TabGraveyard.settings(tgSettings);
  const graveyard = local.graveyard || [];
  const seen = TabGraveyard.refreshSeen(tabs, local.lastSeen, now);

  $("open-count").textContent = `${tabs.length} open tab${tabs.length === 1 ? "" : "s"}`;
  $("open").textContent = graveyard.length ? `🪦 Open the graveyard (${graveyard.length})` : "🪦 Open the graveyard";

  const next = settings.enabled ? TabGraveyard.nextToGo(tabs, seen, now, settings) : [];
  $("next").replaceChildren(
    ...(settings.enabled
      ? next.length
        ? next.map(({ tab, leftMs }) =>
            li("", ["t", tab.title || tab.url], ["when", leftMs ? `in ${TabGraveyard.left(leftMs)}` : "next sweep"]))
        : [li("none", ["t", "Nobody. Pinned, playing and spared tabs are safe."])]
      : [li("none", ["t", "Auto-bury is off."])])
  );

  const after = $("after");
  if (![...after.options].some((o) => Number(o.value) === settings.buryAfterMinutes)) {
    after.append(new Option(`${settings.buryAfterMinutes} min`, settings.buryAfterMinutes));
  }
  after.value = String(settings.buryAfterMinutes);
  $("enabled").checked = settings.enabled;

  activeHost = active && /^https?:/.test(active.url || "") ? TabGraveyard.host(active.url) : "";
  $("spare-row").hidden = !activeHost;
  $("spare-label").textContent = `Never bury ${activeHost}`;
  $("spare").checked = settings.spared.includes(activeHost);

  const stats = TabGraveyard.stats(local.tgStats, now);
  $("today").textContent = `Today: ${stats.buried} buried · ${stats.revived} revived`;
}

function save(change) {
  return chrome.storage.sync.set({ tgSettings: { ...settings, ...change } });
}

$("after").addEventListener("change", (e) => save({ buryAfterMinutes: Number(e.target.value) }));
$("enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
$("spare").addEventListener("change", (e) => {
  const others = settings.spared.filter((h) => h !== activeHost);
  save({ spared: e.target.checked ? [...others, activeHost] : others });
});

$("open").addEventListener("click", async () => {
  const [existing] = await chrome.tabs.query({ url: GRAVEYARD_URL });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: GRAVEYARD_URL });
  }
  window.close();
});

$("sweep").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  const res = await chrome.runtime.sendMessage({ type: "tg-sweep" });
  const n = res ? res.buried : 0;
  btn.textContent = n ? `⚰️ Buried ${n} tab${n === 1 ? "" : "s"}` : "Nothing to bury yet";
  btn.disabled = false;
  refresh();
});

chrome.storage.onChanged.addListener(() => refresh());
refresh();
