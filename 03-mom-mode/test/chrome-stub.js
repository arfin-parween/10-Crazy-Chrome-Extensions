// Fake chrome.* APIs plus the background's button handling, so content.js
// runs inside a normal page for tests and screenshots.
// Starting state comes from the URL hash, e.g. #level=2&night=1&scenario=nag
(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  const num = (k, d) => (params.has(k) ? Number(params.get(k)) : d);
  const now = Date.now();
  window.__MOM_TEST__ = true;
  window.__sent = [];
  window.__errors = [];
  window.addEventListener("error", (e) => window.__errors.push(String(e.message)));
  window.addEventListener("unhandledrejection", (e) => window.__errors.push(String(e.reason)));

  // For night tests, set bedtime to a minute ago so "now" counts as night.
  const night = params.get("night") === "1";
  const d = new Date(now - 60000);
  const bedtime = night && d.getHours() >= 6 ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "23:30";
  const settings = MomState.settings({ bedtimeOn: night, bedtime });

  const level = num("level", 0);
  let mom = { ...MomState.fresh(now), streakMinutes: num("streak", 64), level };
  if (level > 0) {
    const l = MOM_LINES[night ? "night" : "day"][level][0];
    const vars = { mins: mom.streakMinutes, time: MomState.clock(now) };
    mom.say = { id: l.id, text: momFill(l.text, vars), hi: momFill(l.hi, vars), kind: "nag", night };
  }
  if (params.has("break")) {
    const b = night ? MOM_LINES.breakNight[0] : MOM_LINES.breakDay[0];
    mom = { ...mom, level: 0, breakUntil: night ? MomState.nextWake(now) : now + num("break", 300) * 1000, say: { ...b, kind: "break", night } };
  }
  const data = { mom };
  const listeners = [];

  const actions = {
    "mom-snooze": (m, t) => MomState.snooze(m, t, settings),
    "mom-break": (m, t) => MomState.startBreak(m, t, settings),
    "mom-urgent": (m, t) => MomState.endBreakEarly(m, t, settings),
    "mom-summon": (m, t) => MomState.summon(m, t, settings)
  };

  window.__state = () => data.mom;
  window.chrome = {
    storage: {
      local: {
        get(key, cb) {
          const out = key in data ? { [key]: structuredClone(data[key]) } : {};
          setTimeout(() => cb(out), 0);
        },
        set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
            data[k] = structuredClone(v);
          }
          setTimeout(() => listeners.forEach((fn) => fn(structuredClone(changes), "local")), 0);
        }
      },
      onChanged: { addListener: (fn) => listeners.push(fn) }
    },
    runtime: {
      sendMessage(msg) {
        window.__sent.push(msg);
        if (actions[msg.type]) chrome.storage.local.set({ mom: actions[msg.type](data.mom, Date.now()).state });
      }
    }
  };
})();
