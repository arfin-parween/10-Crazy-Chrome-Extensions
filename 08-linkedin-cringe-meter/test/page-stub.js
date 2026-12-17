// Page tests run the real background.js, the real SDK and the real content
// script in one page, with a fake chrome.* joining them. The mock server
// plays LinkedIn and the Anthropic API.
//   #key=ok&model=claude-haiku-5-5&language=hinglish&auto=1&run=basic
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const key = q.get("key") || "ok";
  const lcmSettings = {};
  for (const k of ["model", "language"]) if (q.has(k)) lcmSettings[k] = q.get(k);
  if (q.get("auto") === "1") lcmSettings.auto = true;
  window.__LCM_TEST__ = true;
  window.__LCM_API_BASE__ = location.origin;
  window.importScripts = () => {}; // the scripts are <script> tags here
  window.chrome = makeFakeChrome({
    local: key === "none" ? {} : { lcmKey: `sk-ant-test-${key}` },
    sync: { lcmSettings },
    tabs: [{ id: 7, url: location.href }]
  });
})();
