const $ = (id) => document.getElementById(id);
let settings = djSettings();
let jail = null;

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function renderStatus() {
  if (!jail) return;
  const limit = settings.limitMinutes * 60;
  const used = Math.min(jail.usedSeconds, limit);
  const pct = Math.round((used / limit) * 100);
  const fill = $("fill");
  fill.style.width = pct + "%";
  fill.className = "fill" + (jail.locked || pct >= 100 ? " full" : pct >= 75 ? " warn" : "");
  $("status").classList.toggle("locked", jail.locked);

  if (jail.locked) {
    const left = jail.questionsNeeded - jail.questionsSolved;
    $("status-text").textContent = "🔒 Locked up";
    $("status-sub").textContent = `Open a jail site and answer ${left} more question${left === 1 ? "" : "s"} to get out.`;
  } else {
    $("status-text").textContent = `${fmt(used)} of ${fmt(limit)} used today`;
    const next = Math.min(jail.lockCount + 1, 3);
    $("status-sub").textContent = `${fmt(limit - used)} left. Next lock costs ${next} question${next === 1 ? "" : "s"}.`;
  }
  $("today").textContent =
    `Today: ${jail.bailsToday} bail${jail.bailsToday === 1 ? "" : "s"} paid · ${jail.wrongToday} wrong answer${jail.wrongToday === 1 ? "" : "s"}`;
}

function renderSettings() {
  $("limit").value = String(settings.limitMinutes);
  const box = $("sites");
  box.replaceChildren();
  DJ_SITES.filter((s) => !s.hidden).forEach((s) => {
    const label = document.createElement("label");
    label.className = "check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = settings.sites[s.id] !== false;
    input.addEventListener("change", () => save({ sites: { ...settings.sites, [s.id]: input.checked } }));
    label.append(input, " " + s.name);
    box.appendChild(label);
  });
  document.querySelectorAll("[data-topic]").forEach((input) => {
    input.checked = settings.topics[input.dataset.topic] !== false;
  });
}

function save(patch) {
  settings = { ...settings, ...patch };
  chrome.storage.sync.set({ settings });
  renderSettings();
  renderStatus();
}

$("limit").addEventListener("change", (e) => save({ limitMinutes: Number(e.target.value) }));

document.querySelectorAll("[data-topic]").forEach((input) => {
  input.addEventListener("change", () => {
    const topics = { ...settings.topics, [input.dataset.topic]: input.checked };
    if (!topics.coding && !topics.stats) {
      input.checked = true; // need at least one way out of jail
      return;
    }
    save({ topics });
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.jail) {
    jail = changes.jail.newValue;
    renderStatus();
  }
});

chrome.storage.sync.get("settings", ({ settings: s }) => {
  settings = djSettings(s);
  renderSettings();
  chrome.runtime.sendMessage({ type: "dj-get" }, (state) => {
    jail = state;
    renderStatus();
  });
});
