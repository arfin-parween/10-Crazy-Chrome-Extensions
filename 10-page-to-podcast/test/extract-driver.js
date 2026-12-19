// Runs the real extract.js in a fixture article page, the way
// chrome.scripting.executeScript does (the file's last value is the result),
// and writes that result into <pre id="ptp-results">.
//   ?select=N-M  selects paragraphs N to M first (counting <p> from 0)
addEventListener("load", async () => {
  const q = new URLSearchParams(location.search);
  const r = { errors: [] };
  try {
    if (q.get("select")) {
      const [from, to] = q.get("select").split("-").map(Number);
      const ps = document.querySelectorAll("article p");
      const range = document.createRange();
      range.setStartBefore(ps[from]);
      range.setEndAfter(ps[to]);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
    const code = await (await fetch("/__ext/extract.js")).text();
    r.result = (0, eval)(code);
  } catch (e) {
    r.errors.push(String((e && e.stack) || e));
  }
  const pre = document.createElement("pre");
  pre.id = "ptp-results";
  pre.hidden = true;
  pre.textContent = JSON.stringify(r);
  document.body.append(pre);
});
