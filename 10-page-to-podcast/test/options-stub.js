// The options page test: the real background in the same page, a key or not.
//   ?key=none|ok
(() => {
  const q = new URLSearchParams(location.search);
  const key = q.get("key") || "none";
  window.__PTP_API_BASE__ = location.origin;
  window.importScripts = () => {}; // the scripts are <script> tags here
  window.chrome = makeFakeChrome({ local: key === "none" ? {} : { ptpKey: `sk-ant-test-${key}` } });
})();
