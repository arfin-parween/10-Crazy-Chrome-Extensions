const $ = (id) => document.getElementById(id);
const SVG_NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

let settings = PetState.settings();
let here = "";

// One button per pet, drawn with the same art as the page.
for (const [id, def] of Object.entries(CP_PETS)) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.pet = id;
  const label = document.createElement("span");
  label.textContent = def.name;
  btn.append(def.draw(s), label);
  btn.addEventListener("click", () => save({ pet: id }));
  $("pets").append(btn);
}

async function refresh() {
  const [{ cpSettings }, { cpStats }, [tab]] = await Promise.all([
    chrome.storage.sync.get("cpSettings"),
    chrome.storage.local.get("cpStats"),
    chrome.tabs.query({ active: true, currentWindow: true })
  ]);
  settings = PetState.settings(cpSettings);
  const name = CP_PETS[settings.pet].name;

  for (const b of $("pets").children) b.setAttribute("aria-pressed", String(b.dataset.pet === settings.pet));
  $("size").value = settings.size;
  $("speed").value = settings.speed;
  $("sleepAfter").value = String(settings.sleepAfter);
  $("enabled").checked = settings.enabled;

  here = tab && /^(https?|file):/.test(tab.url || "") ? PetState.host(tab.url) : "";
  $("hide-row").hidden = !here;
  $("hide-label").textContent = `Hide on ${here}`;
  $("hide").checked = settings.pausedSites.includes(here);

  const st = PetState.addStats(cpStats, {}, Date.now());
  const strong = document.createElement("strong");
  strong.textContent = `🐾 ${name} walked ${PetState.distance(st.px)} today`;
  const small = document.createElement("span");
  small.className = "small";
  small.textContent = `💤 ${st.naps} nap${st.naps === 1 ? "" : "s"} · ❤️ petted ${st.pets} time${st.pets === 1 ? "" : "s"}`;
  $("stats").replaceChildren(strong, document.createElement("br"), small);
}

function save(change) {
  return chrome.storage.sync.set({ cpSettings: { ...settings, ...change } });
}

$("size").addEventListener("change", (e) => save({ size: e.target.value }));
$("speed").addEventListener("change", (e) => save({ speed: e.target.value }));
$("sleepAfter").addEventListener("change", (e) => save({ sleepAfter: Number(e.target.value) }));
$("enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
$("hide").addEventListener("change", (e) => {
  const others = settings.pausedSites.filter((h) => h !== here);
  save({ pausedSites: e.target.checked ? [...others, here] : others });
});

chrome.storage.onChanged.addListener(() => refresh());
refresh();
