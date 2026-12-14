// Page tests: a fake chrome.* with the settings from the URL hash, so the
// real content.js runs inside a normal page.
//   #pet=moti&size=large&sleepAfter=15&paused=1&run=follow
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const cpSettings = {};
  for (const k of ["pet", "size", "speed"]) if (q.has(k)) cpSettings[k] = q.get(k);
  if (q.has("sleepAfter")) cpSettings.sleepAfter = Number(q.get("sleepAfter"));
  if (q.get("paused") === "1") cpSettings.pausedSites = ["local files"];
  window.__CP_TEST__ = true;
  // Headless Chrome with --virtual-time-budget runs about one animation frame
  // in total, but it does run timers. So frames come from a 60 fps timer here.
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 1000 / 60);
  window.cancelAnimationFrame = (id) => clearTimeout(id);
  window.chrome = makeFakeChrome({ sync: { cpSettings } });
})();
