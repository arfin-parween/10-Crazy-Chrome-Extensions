// Page tests run the real background.js, the real SDK and the real content
// script in one page, with a fake chrome.* joining them. The mock server
// plays GitHub, its API, raw files and the Anthropic API.
//   #key=ok&model=claude-haiku-5-5&audience=beginner&language=hinglish&run=explain
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const key = q.get("key") || "ok";
  const etrSettings = {};
  for (const k of ["model", "audience", "language"]) if (q.has(k)) etrSettings[k] = q.get(k);
  window.__ETR_TEST__ = true;
  window.__ETR_GITHUB_API__ = location.origin + "/ghapi";
  window.__ETR_RAW__ = location.origin + "/raw";
  window.__ETR_API_BASE__ = location.origin;
  window.importScripts = () => {}; // the scripts are <script> tags here
  window.chrome = makeFakeChrome({
    local: key === "none" ? {} : { etrKey: `sk-ant-test-${key}` },
    sync: { etrSettings }
  });
})();
