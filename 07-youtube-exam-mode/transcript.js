// Reads a YouTube video's transcript the way a person would: open
// "Show transcript" under the video, read the lines, close the panel.
//
// Why not fetch the captions directly? Since 2025 YouTube's caption URLs need a
// proof-of-origin token from its player, and without one they answer with an
// empty page. The transcript panel is YouTube's own page doing the loading, so
// whatever it needs, it already has.
const YemTranscript = (() => {
  const SEGMENTS = "transcript-segment-view-model, ytd-transcript-segment-renderer";
  const SECTION = "ytd-video-description-transcript-section-renderer";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const segments = () => [...document.querySelectorAll(SEGMENTS)];
  const signature = () => {
    const s = segments();
    return s.length ? `${s.length}|${s[0].textContent}|${s[s.length - 1].textContent}` : "";
  };
  const panelOf = (el) => el && el.closest("ytd-engagement-panel-section-list-renderer");
  const isOpen = (panel) => !!panel && /EXPANDED/.test(panel.getAttribute("visibility") || "");

  // One line: <div aria-hidden>4:05</div><div>4 minutes, 5 seconds</div><span role="text">words</span>
  // (older layout: .segment-timestamp and .segment-text)
  function parse(el) {
    const time = el.querySelector(".segment-timestamp, div[aria-hidden='true']");
    const text = el.querySelector(".segment-text, span[role='text']");
    const s = ExamCore.parseTime(time && time.textContent);
    const t = (text ? text.textContent : "").replace(/\s+/g, " ").trim();
    return s == null || !t ? null : { s, t };
  }
  function lines() {
    const out = [];
    for (const el of segments()) {
      const l = parse(el);
      if (l) out.push(l);
    }
    return out.sort((a, b) => a.s - b.s);
  }

  async function until(fn, ms) {
    for (let waited = 0; waited <= ms; waited += 100) {
      const v = fn();
      if (v) return v;
      await sleep(100);
    }
    return null;
  }

  function findButton() {
    const section = document.querySelector(SECTION);
    if (!section) return null;
    return [...section.querySelectorAll("button")][0] || null;
  }

  function closePanel(panel) {
    if (!panel) return;
    const close = panel.querySelector("#visibility-button button, button[aria-label*='Close' i]");
    if (close) close.click();
    else panel.setAttribute("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
  }

  // → { lines: [{s, t}] } or { error: "no-transcript" | "transcript-timeout" | "navigated" }
  async function read(stillHere = () => true) {
    // Already open, the user's own panel: read it and leave it open.
    const first = segments()[0];
    if (first && isOpen(panelOf(first))) return { lines: lines() };

    const before = signature();
    // The description loads a little after the player.
    const button = await until(findButton, 15000);
    if (!stillHere()) return { error: "navigated" };
    if (!button) return { error: "no-transcript" };
    button.click();
    // Wait for this video's lines (the last video's may still be in the page).
    const ok = await until(() => signature() !== before && segments().length > 0, 12000);
    if (!stillHere()) return { error: "navigated" };
    if (!ok) return { error: "transcript-timeout" };
    await sleep(300); // let the rest of the list arrive
    const got = lines();
    closePanel(panelOf(segments()[0]));
    return got.length ? { lines: got } : { error: "no-transcript" };
  }

  return { read, parse };
})();
