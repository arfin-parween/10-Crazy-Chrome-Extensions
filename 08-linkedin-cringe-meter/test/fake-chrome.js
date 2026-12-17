// A small in-memory chrome.* for tests. Works in Node (vm) and in a page.
// Covers storage, tabs, scripting, action, runtime messaging, ports
// (runtime.connect / onConnect) and the install event.
(function (global) {
  function makeFakeChrome(opts = {}) {
    const listeners = {};
    const event = (name) => ({
      addListener: (fn) => (listeners[name] = listeners[name] || []).push(fn),
      removeListener: (fn) => (listeners[name] = (listeners[name] || []).filter((f) => f !== fn))
    });
    const fire = (name, ...args) => (listeners[name] || []).map((fn) => fn(...args));
    const later = (fn) => setTimeout(fn, 0); // Chrome delivers events asynchronously
    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
    // Real chrome.storage answers on a later tick (it's IPC).
    const tick = () => new Promise((r) => setTimeout(r, 0));

    const log = { injected: [], sent: [], toTabs: [], menus: [], optionsOpened: 0, ports: 0, disconnects: 0 };
    const areas = { local: clone(opts.local || {}), sync: clone(opts.sync || {}) };
    const tabs = (opts.tabs || []).map((t) => ({ windowId: 1, active: false, ...t }));

    function storageArea(name) {
      return {
        async get(keys) {
          await tick();
          const all = areas[name];
          if (keys == null) return clone(all);
          const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
          const out = {};
          for (const k of list) if (k in all) out[k] = clone(all[k]);
          return out;
        },
        async set(obj) {
          await tick();
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: clone(areas[name][k]), newValue: clone(v) };
            areas[name][k] = clone(v);
          }
          later(() => fire("storage.onChanged", changes, name));
        },
        async remove(keys) {
          await tick();
          for (const k of [].concat(keys)) delete areas[name][k];
        }
      };
    }

    // "https://github.com/*" style match patterns
    const matchPattern = (pattern, url) =>
      new RegExp("^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$").test(url || "");

    // Two linked ends. A message or a disconnect reaches the other end on a
    // later tick, like in Chrome; a disconnect fires only on the other end.
    function makePortPair(name) {
      const make = () => {
        const msgs = [];
        const discs = [];
        return {
          name,
          closed: false,
          onMessage: { addListener: (fn) => msgs.push(fn), removeListener: () => {} },
          onDisconnect: { addListener: (fn) => discs.push(fn), removeListener: () => {} },
          _msgs: msgs,
          _discs: discs,
          postMessage(m) {
            if (this.closed) throw new Error("Attempting to use a disconnected port object");
            const other = this.other;
            const copy = clone(m);
            later(() => !other.closed && other._msgs.forEach((fn) => fn(copy, other)));
          },
          disconnect() {
            if (this.closed) return;
            this.closed = true;
            log.disconnects++;
            const other = this.other;
            later(() => {
              if (other.closed) return;
              other.closed = true;
              other._discs.forEach((fn) => fn(other));
            });
          }
        };
      };
      const a = make();
      const b = make();
      a.other = b;
      b.other = a;
      return [a, b];
    }

    const chrome = {
      storage: { local: storageArea("local"), sync: storageArea("sync"), onChanged: event("storage.onChanged") },
      tabs: {
        async query(q = {}) {
          await tick();
          return clone(tabs.filter((t) => (q.url ? matchPattern(q.url, t.url) : true)));
        },
        // In a page test the content script shares the page with the
        // background, so a message to "the tab" reaches the same listeners.
        sendMessage(tabId, msg) {
          log.toTabs.push({ tabId, msg: clone(msg) });
          return new Promise((resolve) => later(() => {
            fire("runtime.onMessage", clone(msg), { tab: { id: tabId } }, () => {});
            resolve();
          }));
        }
      },
      contextMenus: {
        create(item) {
          log.menus.push(clone(item));
        },
        removeAll(cb) {
          log.menus.length = 0;
          later(() => cb && cb());
        },
        onClicked: event("contextMenus.onClicked")
      },
      scripting: {
        async executeScript({ target, files }) {
          const t = tabs.find((x) => x.id === target.tabId);
          if (!t || t.crashed) throw new Error("Cannot access tab " + target.tabId);
          log.injected.push({ tabId: target.tabId, files });
          return [];
        }
      },
      action: { onClicked: event("action.onClicked") },
      runtime: {
        openOptionsPage() {
          log.optionsOpened++;
          return Promise.resolve();
        },
        sendMessage(msg) {
          log.sent.push(clone(msg));
          return new Promise((resolve) => {
            let waiting = false;
            let done = false;
            const respond = (v) => {
              if (!done) {
                done = true;
                resolve(clone(v));
              }
            };
            for (const fn of listeners["runtime.onMessage"] || []) {
              if (fn(clone(msg), {}, respond) === true) waiting = true;
            }
            if (!waiting) respond(undefined);
          });
        },
        connect({ name } = {}) {
          const [mine, theirs] = makePortPair(name);
          log.ports++;
          later(() => fire("runtime.onConnect", theirs));
          return mine;
        },
        onMessage: event("runtime.onMessage"),
        onConnect: event("runtime.onConnect"),
        onInstalled: event("runtime.onInstalled")
      },

      // ---- test helpers ----
      __fire: fire,
      __log: log,
      __areas: areas
    };
    return chrome;
  }

  global.makeFakeChrome = makeFakeChrome;
  if (typeof module !== "undefined") module.exports = { makeFakeChrome };
})(typeof globalThis !== "undefined" ? globalThis : this);
