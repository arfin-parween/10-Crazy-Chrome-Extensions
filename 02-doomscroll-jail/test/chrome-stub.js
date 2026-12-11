// Fake chrome.* APIs plus a copy of the background worker's message handling,
// so content.js runs inside a normal page for tests and screenshots.
// Starting state comes from the URL hash, e.g. #used=55&limit=1&scenario=lock
(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  const num = (k, d) => (params.has(k) ? Number(params.get(k)) : d);
  window.__DJ_TEST__ = true;
  window.__sent = [];
  window.__errors = [];
  window.addEventListener("error", (e) => window.__errors.push(String(e.message)));
  window.addEventListener("unhandledrejection", (e) => window.__errors.push(String(e.reason)));

  const lockCount = num("lockCount", 0);
  const locked = params.get("locked") === "1";
  const areas = {
    local: {
      jail: {
        ...JailState.fresh(Date.now()),
        usedSeconds: num("used", 0),
        locked,
        lockCount,
        questionsNeeded: locked ? Math.min(lockCount || 1, 3) : 0,
        bailsToday: num("bails", 0)
      }
    },
    sync: { settings: { limitMinutes: num("limit", 10) } }
  };
  const listeners = [];

  function makeArea(name) {
    const data = areas[name];
    return {
      get(keys, cb) {
        const list = keys == null ? Object.keys(data) : [].concat(keys);
        const out = {};
        list.forEach((k) => k in data && (out[k] = structuredClone(data[k])));
        if (cb) setTimeout(() => cb(out), 0);
        else return Promise.resolve(out);
      },
      set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
          data[k] = structuredClone(v);
        }
        setTimeout(() => listeners.forEach((fn) => fn(structuredClone(changes), name)), 0);
        return Promise.resolve();
      }
    };
  }

  function background(msg) {
    const limit = djSettings(areas.sync.settings).limitMinutes * 60;
    const s = JailState.normalize(areas.local.jail, Date.now());
    let next = s;
    if (msg.type === "dj-tick") next = JailState.addTime(s, msg.seconds, limit);
    if (msg.type === "dj-answer") next = JailState.answer(s, msg.correct === true);
    if (next !== s || msg.type === "dj-get") chrome.storage.local.set({ jail: next });
    return next;
  }

  window.__state = () => areas.local.jail;
  window.chrome = {
    storage: {
      local: makeArea("local"),
      sync: makeArea("sync"),
      onChanged: { addListener: (fn) => listeners.push(fn) }
    },
    runtime: {
      sendMessage(msg, cb) {
        window.__sent.push(msg);
        const res = background(msg);
        if (cb) setTimeout(() => cb(structuredClone(res)), 0);
      }
    }
  };
})();
