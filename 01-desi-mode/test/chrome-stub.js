// Minimal fake of the chrome.* APIs the content script uses, so content.js
// can run inside a normal page for tests and screenshots.
// Settings come from the URL hash: #full = Full masala, #off = disabled.
(() => {
  const hash = location.hash.slice(1);
  const stored = {
    enabled: hash !== "off",
    spice: hash === "full" ? "full" : "mild",
    pausedSites: []
  };
  window.__desiCount = 0;
  window.chrome = {
    storage: {
      sync: { get: (defaults, cb) => cb({ ...defaults, ...stored }), set: () => {} },
      onChanged: { addListener: () => {} }
    },
    runtime: {
      sendMessage: (msg) => {
        if (msg.type === "desi-count") {
          window.__desiCount = msg.count;
          document.documentElement.dataset.desiCount = msg.count;
        }
      },
      onMessage: { addListener: () => {} }
    }
  };
})();
