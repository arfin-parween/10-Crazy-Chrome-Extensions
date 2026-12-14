// Page tests run the real background.js, the real SDK and the real content
// script in one page, with a fake chrome.* joining them. The mock server
// plays GitHub and the Anthropic API.
//   #key=ok&model=claude-haiku-5-5&heat=savage&language=hinglish&run=file
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const key = q.get("key") || "ok";
  const rmcSettings = {};
  for (const k of ["model", "heat", "language"]) if (q.has(k)) rmcSettings[k] = q.get(k);
  window.__RMC_TEST__ = true;
  window.__RMC_GITHUB__ = location.origin;
  window.__RMC_API_BASE__ = location.origin;
  window.importScripts = () => {}; // the scripts are <script> tags here
  window.chrome = makeFakeChrome({
    local: key === "none" ? {} : { rmcKey: `sk-ant-test-${key}` },
    sync: { rmcSettings }
  });
})();
