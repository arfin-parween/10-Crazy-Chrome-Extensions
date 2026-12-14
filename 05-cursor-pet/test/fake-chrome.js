// A small in-memory chrome.* for tests. Works in Node (vm) and in a page.
// Covers storage, tabs, windows, alarms, action, scripting, runtime
// messaging and the install/startup events. (Copied from Day 4, plus
// scripting and a record of sent messages.)
(function (global) {
  function makeFakeChrome(opts = {}) {
    const listeners = {};
    const event = (name) => ({
      addListener: (fn) => (listeners[name] = listeners[name] || []).push(fn),
      removeListener: () => {}
    });
    const fire = (name, ...args) => (listeners[name] || []).map((fn) => fn(...args));
    const later = (fn) => setTimeout(fn, 0); // Chrome fires events asynchronously
    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

    const log = { created: [], removed: [], focused: [], seq: [], badge: "", alarms: {}, injected: [], sent: [] };
    const areas = { local: clone(opts.local || {}), sync: clone(opts.sync || {}) };
    let tabs = (opts.tabs || []).map((t) => ({
      windowId: 1, active: false, pinned: false, audible: false, incognito: false, title: "", ...t
    }));
    let nextId = Math.max(1000, ...tabs.map((t) => t.id + 1));

    // Real chrome.storage answers on a later tick (it's IPC), so two updates
    // can interleave. Answering right away would hide lost-update bugs.
    const tick = () => new Promise((r) => setTimeout(r, 0));

    function storageArea(name) {
      return {
        async get(keys) {
          await tick();
          const all = areas[name];
          if (keys == null) return clone(all);
          const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
          const out = {};
          for (const k of list) {
            if (k in all) out[k] = clone(all[k]);
            else if (keys && typeof keys === "object" && !Array.isArray(keys)) out[k] = clone(keys[k]);
          }
          return out;
        },
        async set(obj) {
          await tick();
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: clone(areas[name][k]), newValue: clone(v) };
            areas[name][k] = clone(v);
            log.seq.push(`set:${k}`);
          }
          later(() => fire("storage.onChanged", changes, name));
        }
      };
    }

    function matches(t, q) {
      if (q.active !== undefined && t.active !== q.active) return false;
      if (q.currentWindow && t.windowId !== 1) return false;
      if (q.url !== undefined && t.url !== q.url) return false;
      return true;
    }

    const chrome = {
      storage: { local: storageArea("local"), sync: storageArea("sync"), onChanged: event("storage.onChanged") },
      tabs: {
        async query(q = {}) {
          await tick();
          return clone(tabs.filter((t) => matches(t, q)));
        },
        async get(id) {
          const t = tabs.find((x) => x.id === id);
          if (!t) throw new Error("No tab with id " + id);
          return clone(t);
        },
        async create({ url, active = true }) {
          if (opts.failCreate && opts.failCreate.test(url)) throw new Error("Cannot open " + url);
          const tab = { id: nextId++, windowId: 1, url, title: url, active: !!active, pinned: false, audible: false, incognito: false };
          if (tab.active) tabs.forEach((t) => t.windowId === 1 && (t.active = false));
          tabs.push(tab);
          log.created.push({ url, active: !!active });
          later(() => fire("tabs.onCreated", clone(tab)));
          return clone(tab);
        },
        async remove(ids) {
          for (const id of [].concat(ids)) {
            if (!tabs.some((t) => t.id === id)) continue;
            tabs = tabs.filter((t) => t.id !== id);
            log.removed.push(id);
            log.seq.push(`remove:${id}`);
            later(() => fire("tabs.onRemoved", id, { windowId: 1 }));
          }
        },
        async update(id, props) {
          const t = tabs.find((x) => x.id === id);
          if (t && props.active) {
            tabs.forEach((x) => x.windowId === t.windowId && (x.active = false));
            t.active = true;
          }
          return clone(t);
        },
        onActivated: event("tabs.onActivated"),
        onCreated: event("tabs.onCreated"),
        onRemoved: event("tabs.onRemoved")
      },
      windows: {
        async update(id) {
          log.focused.push(id);
        }
      },
      alarms: {
        create(name, info) {
          log.alarms[name] = info;
        },
        async get(name) {
          return log.alarms[name] ? { name, ...log.alarms[name] } : undefined;
        },
        onAlarm: event("alarms.onAlarm")
      },
      scripting: {
        async executeScript({ target, files }) {
          const t = tabs.find((x) => x.id === target.tabId);
          if (!t || /chromewebstore|^chrome:/.test(t.url)) throw new Error("Cannot access " + (t && t.url));
          log.injected.push({ tabId: target.tabId, files });
          return [];
        }
      },
      action: {
        setBadgeText({ text }) {
          log.badge = text;
        },
        setBadgeBackgroundColor() {}
      },
      runtime: {
        getURL: (p) => (opts.base || "") + String(p).replace(/^\//, ""),
        sendMessage(msg) {
          log.sent.push(clone(msg));
          return new Promise((resolve) => {
            let waiting = false;
            let done = false;
            const respond = (v) => {
              if (!done) {
                done = true;
                resolve(v);
              }
            };
            for (const fn of listeners["runtime.onMessage"] || []) {
              if (fn(msg, {}, respond) === true) waiting = true;
            }
            if (!waiting) respond(undefined);
          });
        },
        onMessage: event("runtime.onMessage"),
        onInstalled: event("runtime.onInstalled"),
        onStartup: event("runtime.onStartup")
      },

      // ---- test helpers ----
      __fire: fire,
      __log: log,
      __areas: areas,
      __tabs: () => clone(tabs),
      __setTabs(list) {
        tabs = list.map((t) => ({ windowId: 1, active: false, pinned: false, audible: false, incognito: false, title: "", ...t }));
      },
      // The user clicks a tab.
      __activate(id) {
        const t = tabs.find((x) => x.id === id);
        tabs.forEach((x) => x.windowId === t.windowId && (x.active = false));
        t.active = true;
        later(() => fire("tabs.onActivated", { tabId: id, windowId: t.windowId }));
      }
    };
    return chrome;
  }

  global.makeFakeChrome = makeFakeChrome;
  if (typeof module !== "undefined") module.exports = { makeFakeChrome };
})(typeof globalThis !== "undefined" ? globalThis : this);
