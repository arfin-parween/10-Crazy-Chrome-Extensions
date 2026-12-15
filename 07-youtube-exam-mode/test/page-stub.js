// Page tests run the real background.js, the real SDK and the real content
// script in one page, with a fake chrome.* joining them. The mock server
// plays YouTube and the Anthropic API.
//   #key=ok&every=3&count=3&mode=strict&auto=1&run=basic
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const key = q.get("key") || "ok";
  // Watch pages quiz every 3 minutes unless told otherwise; the settings page
  // starts from nothing saved, to show the defaults.
  const yemSettings = location.pathname === "/watch" ? { every: 3 } : {};
  for (const k of ["model", "mode", "language"]) if (q.has(k)) yemSettings[k] = q.get(k);
  for (const k of ["every", "count"]) if (q.has(k)) yemSettings[k] = Number(q.get(k));
  if (q.get("auto") === "1") yemSettings.auto = true;
  window.__YEM_TEST__ = true;
  window.__YEM_API_BASE__ = location.origin;
  window.importScripts = () => {}; // the scripts are <script> tags here
  window.chrome = makeFakeChrome({
    local: key === "none" ? {} : { yemKey: `sk-ant-test-${key}` },
    sync: { yemSettings }
  });
})();
