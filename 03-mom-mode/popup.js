const $ = (id) => document.getElementById(id);
let settings = MomState.settings();
let mom = null;

const fmtMins = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);
const fmtMs = (ms) => fmtMins(Math.max(0, Math.ceil(ms / 60000)));

function renderStatus() {
  if (!mom) return;
  const now = Date.now();
  const view = MomState.view(mom, now);
  const night = MomState.isNight(now, settings);
  const status = $("status");
  status.className = "status";
  $("bar").hidden = false;
  const pct = Math.min(100, Math.round((mom.streakMinutes / settings.limitMinutes) * 100));
  $("fill").style.width = pct + "%";

  if (view === "break") {
    status.classList.add("resting");
    $("bar").hidden = true;
    $("status-text").textContent = mom.say && mom.say.night ? "😴 Lights out" : "☕ On a break";
    $("status-sub").textContent = `${fmtMs(mom.breakUntil - now)} left. Mummy is happy.`;
  } else if (view === "nag") {
    status.classList.add("angry");
    $("status-text").textContent = ["", "🙂", "😠", "😡"][mom.level] + " Mummy is waiting for an answer";
    $("status-sub").textContent = "Go back to your tab and answer her.";
  } else if (mom.snoozedUntil && now < mom.snoozedUntil) {
    status.classList.add("angry");
    $("status-text").textContent = `😤 Snoozed (${mom.level}/3)`;
    $("status-sub").textContent = `She's back in ${fmtMs(mom.snoozedUntil - now)}, and angrier.`;
  } else {
    if (night) status.classList.add("night");
    $("status-text").textContent = `🧑‍💻 ${fmtMins(mom.streakMinutes)} without a break`;
    $("status-sub").textContent = night
      ? "🌙 It's past bedtime. She'll be here any minute."
      : `Break reminder at ${fmtMins(settings.limitMinutes)}.` +
        (settings.bedtimeOn ? ` Bedtime ${settings.bedtime}.` : "");
  }
  const st = mom.stats;
  $("today").textContent = `Today: ${st.visits} visit${st.visits === 1 ? "" : "s"} · ${st.snoozes} snooze${st.snoozes === 1 ? "" : "s"} · ${st.breaks} break${st.breaks === 1 ? "" : "s"}`;
}

function renderSettings() {
  $("limit").value = String(settings.limitMinutes);
  $("bedtimeOn").checked = settings.bedtimeOn;
  $("bedtime").value = settings.bedtime;
  $("bedtime").disabled = !settings.bedtimeOn;
  $("breakMinutes").value = String(settings.breakMinutes);
  $("voiceOn").checked = settings.voiceOn;
}

function save(patch) {
  settings = { ...settings, ...patch };
  chrome.storage.sync.set({ momSettings: settings });
  renderSettings();
  renderStatus();
}

$("limit").addEventListener("change", (e) => save({ limitMinutes: Number(e.target.value) }));
$("bedtimeOn").addEventListener("change", (e) => save({ bedtimeOn: e.target.checked }));
$("bedtime").addEventListener("change", (e) => e.target.value && save({ bedtime: e.target.value }));
$("breakMinutes").addEventListener("change", (e) => save({ breakMinutes: Number(e.target.value) }));
$("voiceOn").addEventListener("change", (e) => save({ voiceOn: e.target.checked }));
$("test-voice").addEventListener("click", () => chrome.runtime.sendMessage({ type: "mom-test-voice" }));
$("call").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "mom-summon" });
  window.close(); // get out of the way so you can see her
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.mom) {
    mom = changes.mom.newValue;
    renderStatus();
  }
});

chrome.storage.sync.get("momSettings", ({ momSettings }) => {
  settings = MomState.settings(momSettings);
  renderSettings();
  chrome.runtime.sendMessage({ type: "mom-get" }, (state) => {
    mom = state;
    renderStatus();
  });
});
