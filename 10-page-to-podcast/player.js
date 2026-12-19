// The player tab: asks the background for the episode, shows the script as
// it's written, and reads it aloud with the computer's own voices.
// Tests swap in a fake speech engine through these two names.
const synth = window.__PTP_SYNTH__ || window.speechSynthesis;
const Utter = window.__PTP_UTTER__ || window.SpeechSynthesisUtterance;
const $ = (id) => document.getElementById(id);
const jobId = location.hash.slice(1);

const ep = { article: null, language: PTP_DEFAULTS.language, text: "", title: "", lines: [], done: false };
// run counts restarts: callbacks from an utterance of an older run are ignored.
const play = { on: false, at: 0, run: 0, waiting: false, live: [] };
let prefs = { voiceA: "", voiceB: "", rate: 1 };
let voices = [];
let port = null;
let streaming = "";

// ---------------------------------------------------------------- the page
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  el.append(...kids.filter((k) => k != null));
  return el;
}

function hosts() {
  return PTP_LANGUAGES[ep.language].hosts;
}

function showHeader() {
  const a = ep.article;
  const title = ep.title || (a && a.title) || "Page to Podcast";
  $("title").textContent = title;
  document.title = `${title} · Page to Podcast`;
  if (!a || !a.url) return;
  const bits = ["From ", h("a", { href: a.url, target: "_blank", rel: "noopener" }, a.title || a.url)];
  if (a.site) bits.push(` · ${a.site}`);
  if (a.from === "selection") bits.push(" · the part you selected");
  if (a.cut) bits.push(" · first part only (long article)");
  $("source").replaceChildren(...bits);
}

function setStatus(text) {
  $("status").textContent = text;
}

function renderLines() {
  const list = $("script");
  const names = hosts();
  for (let i = list.children.length; i < ep.lines.length; i++) {
    const line = ep.lines[i];
    const name = names[line.host];
    list.append(
      h(
        "li",
        { class: `line ${line.host ? "b" : "a"}`, tabindex: "0", "data-i": String(i), onclick: () => start(i) },
        h("span", { class: "who", "aria-hidden": "true" }, name[0]),
        h("span", { class: "bubble" }, h("span", { class: "name" }, name), line.text)
      )
    );
  }
  $("name-a").textContent = names[0];
  $("name-b").textContent = names[1];
}

function streamStatus() {
  if (ep.done) return;
  const n = ep.lines.length;
  setStatus(n ? `Claude is writing the episode… ${n} line${n === 1 ? "" : "s"} so far. You can start listening now.` : "Claude is writing the episode…");
}

let lastNow = -1;
function ui() {
  const n = ep.lines.length;
  const items = $("script").children;
  for (let i = 0; i < items.length; i++) {
    items[i].classList.toggle("now", play.on && i === play.at);
    items[i].classList.toggle("said", i < play.at);
    if (play.on && i === play.at) items[i].setAttribute("aria-current", "true");
    else items[i].removeAttribute("aria-current");
  }
  if (play.on && play.at !== lastNow && items[play.at]) {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    items[play.at].scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }
  lastNow = play.on ? play.at : -1;

  const finished = ep.done && n > 0 && play.at >= n;
  $("play").disabled = n === 0;
  $("play").textContent = play.on ? "⏸ Pause" : finished ? "↺ Play again" : play.at > 0 ? "▶ Resume" : "▶ Play";
  $("prev").disabled = n === 0 || play.at === 0;
  $("next").disabled = n === 0 || play.at >= n - 1;
  $("progress").firstElementChild.style.width = n ? `${Math.min(100, (play.at / n) * 100)}%` : "0";
  if (play.on && play.waiting) setStatus("Waiting for Claude to write the next line…");
  else if (play.on) setStatus(`Playing line ${play.at + 1} of ${n}${ep.done ? "" : " (more coming)"}.`);
  else if (finished) setStatus("That's the episode. Click any line to hear it again.");
  else if (ep.done && n) setStatus(play.at > 0 ? `Paused at line ${play.at + 1} of ${n}.` : `Ready: ${n} lines, about ${minutes()} min. Press Play.`);
  else streamStatus();
}

function minutes() {
  return PodcastCore.minutes(PodcastCore.words(ep.lines.map((l) => l.text).join(" ")), ep.language);
}

// ---------------------------------------------------------------- voices
function loadVoices() {
  voices = synth.getVoices() || [];
  const picked = pick();
  for (const [key, sel] of [["voiceA", $("voice-a")], ["voiceB", $("voice-b")]]) {
    const prefsLang = PTP_LANGUAGES[ep.language].voiceLangs;
    const rank = (v) => {
      const i = prefsLang.findIndex((p) => v.lang.toLowerCase().startsWith(p.toLowerCase()));
      return i < 0 ? 99 : i;
    };
    const sorted = [...voices].sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name));
    sel.replaceChildren(h("option", { value: "" }, "Automatic"), ...sorted.map((v) => h("option", { value: v.name }, `${v.name} (${v.lang})`)));
    sel.value = voices.some((v) => v.name === prefs[key]) ? prefs[key] : "";
  }
  const notes = {
    "no-hindi":
      "No Hindi voice is installed, so an English voice reads the Hinglish and the Hindi words may sound off. Windows: Settings › Time & language › Speech › Add voices › Hindi. Mac: System Settings › Accessibility › Spoken Content › System voice › Manage Voices.",
    "one-voice": "Only one voice fits this language, so both hosts share it at different pitches.",
    "no-voice": "This computer has no speech voices Chrome can use. You can still read the script."
  };
  $("voice-note").textContent = notes[picked.note] || "";
  if (picked.note && voices.length) $("voices").open = true;
}

function pick() {
  return PodcastCore.pickVoices(
    voices.map((v) => ({ name: v.name, lang: v.lang })),
    ep.language,
    { a: prefs.voiceA, b: prefs.voiceB }
  );
}

function voiceFor(host) {
  const p = pick()[host ? "b" : "a"];
  if (!p) return { voice: null, lang: ep.language === "hinglish" ? "hi-IN" : "en-US", pitch: 1 };
  return { voice: voices.find((v) => v.name === p.name) || null, lang: p.lang, pitch: p.pitch };
}

// ---------------------------------------------------------------- speaking
function start(i) {
  if (!ep.lines.length) return;
  play.run++;
  synth.cancel();
  play.on = true;
  play.at = Math.max(0, Math.min(i, ep.lines.length - 1));
  play.waiting = false;
  speakLine(play.run);
}

function pause() {
  play.run++;
  play.on = false;
  play.waiting = false;
  synth.cancel();
  ui();
}

function speakLine(run) {
  if (run !== play.run) return;
  const line = ep.lines[play.at];
  if (!line) {
    if (!ep.done) {
      play.waiting = true; // the next line isn't written yet
      return ui();
    }
    play.on = false;
    play.waiting = false;
    return ui();
  }
  play.waiting = false;
  const pieces = PodcastCore.speakable(line.text);
  const v = voiceFor(line.host);
  let k = 0;
  const next = () => {
    if (run !== play.run) return;
    if (k >= pieces.length) {
      play.at++;
      return speakLine(run);
    }
    const u = new Utter(pieces[k++]);
    if (v.voice) u.voice = v.voice;
    u.lang = v.lang;
    u.pitch = v.pitch;
    u.rate = prefs.rate;
    let over = false;
    const after = () => {
      if (over) return;
      over = true;
      next();
    };
    u.onend = after;
    // "interrupted" and "canceled" come from our own cancel(), and run has
    // moved on by then. Any other error skips the piece rather than stall.
    u.onerror = after;
    // Chrome can drop an utterance nothing points at before it finishes.
    play.live.push(u);
    if (play.live.length > 4) play.live.shift();
    synth.speak(u);
  };
  ui();
  next();
}

function moreLines() {
  renderLines();
  if (play.on && play.waiting) speakLine(play.run);
  else ui();
}

// ---------------------------------------------------------------- the episode
function parse(final) {
  const out = PodcastCore.parseScript(ep.text, final, ep.language);
  if (out.title && out.title !== ep.title) {
    ep.title = out.title;
    showHeader();
  }
  // While streaming, lines only ever get added, so the old ones stay put.
  ep.lines = out.lines.length >= ep.lines.length ? out.lines : ep.lines;
}

const PROBLEMS = {
  gone: () => "This tab has lost its article (the browser was restarted since it opened). Go back to the page and click 🎙 again.",
  "cant-read": () => "Chrome doesn't let extensions read this kind of page (browser pages, the Chrome Web Store, the built-in PDF viewer). Open a normal article and try there.",
  "too-short": (m) => `Found only ${m.words || 0} words of article text on that page, which isn't enough for an episode. Open the article itself, or select the text you want and try again.`,
  "no-text": () => "Couldn't find any article text on that page. Select the text you want and try again.",
  "no-key": () => "Add your Anthropic API key in settings, then click Try again.",
  "bad-key": () => "Anthropic didn't accept the saved API key. Check it in settings.",
  forbidden: () => "This API key can't use the chosen model. Check its workspace in the Claude Console, or pick another model in settings.",
  "rate-limit": () => "Anthropic is rate-limiting your key right now. Wait a minute, then try again.",
  "bad-request": (m) => `Anthropic rejected the request: ${m.detail || "no reason given"}`,
  offline: () => "Couldn't reach Anthropic. Check your internet connection, then try again.",
  busy: () => "Anthropic's servers are busy. Try again in a minute.",
  api: (m) => `Anthropic returned an error${m.status ? ` (${m.status})` : ""}: ${m.detail || "no details"}`,
  refusal: () => "Claude declined to turn this page into an episode.",
  "bad-script": () => "Claude's reply didn't come back as a script. Try again.",
  lost: () => "The connection to the extension dropped before the episode was finished. Try again.",
  unknown: (m) => `Something went wrong: ${m.detail || "unknown error"}`
};
const NEEDS_SETTINGS = new Set(["no-key", "bad-key", "forbidden"]);
const CANT_RETRY = new Set(["gone", "cant-read", "too-short", "no-text"]);

function problem(msg) {
  const say = PROBLEMS[msg.code] || PROBLEMS.unknown;
  $("problem-text").textContent = say(msg);
  $("problem-settings").hidden = !NEEDS_SETTINGS.has(msg.code);
  $("problem-retry").hidden = CANT_RETRY.has(msg.code);
  $("problem").hidden = false;
  ep.done = true;
  setStatus(ep.lines.length ? "The episode stopped early. What arrived can still be played." : "");
  if (ep.lines.length) $("footer").hidden = false;
  if (play.on && play.waiting) speakLine(play.run);
  else ui();
}

function finish(msg, cached) {
  ep.text = msg.text;
  ep.language = msg.language || ep.language;
  parse(true);
  ep.done = true;
  renderLines();
  const model = (PTP_MODELS[msg.model] && PTP_MODELS[msg.model].name) || msg.model || "";
  let cost;
  if (cached) cost = "Saved episode, so playing it again was free. Make again writes a new one (and Anthropic bills it again).";
  else cost = `Written by ${model} for ${PodcastCore.money(msg.cost) || "an unknown cost"}.`;
  if (msg.stop === "max_tokens") cost += " It reached the length limit, so it ends early.";
  $("cost").textContent = cost;
  $("footer").hidden = false;
  loadVoices();
  if (play.on && play.waiting) speakLine(play.run);
  else ui();
}

function askForEpisode(force) {
  if (port) port.disconnect();
  pause();
  Object.assign(ep, { text: "", title: "", lines: [], done: false });
  Object.assign(play, { at: 0 });
  $("script").replaceChildren();
  $("problem").hidden = true;
  $("footer").hidden = true;
  showHeader();
  setStatus("Starting…");
  ui();

  const me = chrome.runtime.connect({ name: "podcast" });
  port = me;
  let over = false;
  me.onMessage.addListener((msg) => {
    if (port !== me) return;
    if (msg.type === "start") {
      ep.language = msg.language;
      setStatus(`Claude is writing a ${msg.minutes}-minute episode…`);
      loadVoices();
      return renderLines();
    }
    if (msg.type === "text") {
      ep.text += msg.text;
      parse(false);
      return moreLines();
    }
    over = true;
    if (msg.type === "done") finish(msg, false);
    else if (msg.type === "cached") finish(msg, true);
    else if (msg.type === "error") problem(msg);
    me.disconnect();
    if (port === me) port = null;
  });
  me.onDisconnect.addListener(() => {
    if (port === me) port = null;
    if (!over) problem({ code: "lost" });
  });
  me.postMessage({ type: "make", id: jobId, force: !!force });
}

function slug(s) {
  return (String(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "episode") + ".txt";
}

// ---------------------------------------------------------------- controls
$("play").addEventListener("click", () => {
  if (play.on) return pause();
  start(play.at >= ep.lines.length ? 0 : play.at);
});
$("prev").addEventListener("click", () => (play.on ? start(play.at - 1) : ((play.at = Math.max(0, play.at - 1)), ui())));
$("next").addEventListener("click", () => (play.on ? start(play.at + 1) : ((play.at = Math.min(ep.lines.length - 1, play.at + 1)), ui())));
$("rate").addEventListener("change", (e) => {
  prefs.rate = Number(e.target.value) || 1;
  savePrefs();
  if (play.on) start(play.at);
});
for (const [id, key] of [["voice-a", "voiceA"], ["voice-b", "voiceB"]]) {
  $(id).addEventListener("change", (e) => {
    prefs[key] = e.target.value;
    savePrefs();
    loadVoices();
    if (play.on) start(play.at);
  });
}
$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(PodcastCore.plainText(ep, ep.article || {}, ep.language));
  $("copy").textContent = "Copied ✓";
  setTimeout(() => ($("copy").textContent = "Copy script"), 1500);
});
$("download").addEventListener("click", () => {
  const blob = new Blob([PodcastCore.plainText(ep, ep.article || {}, ep.language)], { type: "text/plain;charset=utf-8" });
  const a = h("a", { href: URL.createObjectURL(blob), download: slug(ep.title || (ep.article && ep.article.title) || "") });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});
$("again").addEventListener("click", () => askForEpisode(true));
$("problem-retry").addEventListener("click", () => askForEpisode(false));
for (const id of ["settings", "problem-settings"]) $(id).addEventListener("click", () => chrome.runtime.openOptionsPage());

document.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target;
  if (t.closest && t.closest("button, select, summary, a, input")) return;
  if (t.classList && t.classList.contains("line") && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    return start(Number(t.dataset.i));
  }
  if (e.key === " ") {
    e.preventDefault();
    $("play").click();
  } else if (e.key === "ArrowLeft" && !$("prev").disabled) $("prev").click();
  else if (e.key === "ArrowRight" && !$("next").disabled) $("next").click();
});
addEventListener("pagehide", () => synth.cancel());

function savePrefs() {
  chrome.storage.local.set({ ptpPlayer: prefs });
}

// ---------------------------------------------------------------- start
(async () => {
  const [{ ptpPlayer }, session] = await Promise.all([chrome.storage.local.get("ptpPlayer"), chrome.storage.session.get("job:" + jobId)]);
  prefs = { ...prefs, ...(ptpPlayer || {}) };
  $("rate").value = String(prefs.rate);
  if (!$("rate").value) $("rate").value = "1";
  const job = session["job:" + jobId];
  ep.article = job ? job.article : null;
  if (synth.addEventListener) synth.addEventListener("voiceschanged", loadVoices);
  loadVoices();
  askForEpisode(false);
})();

window.__ptp = { ep, play, get prefs() { return prefs; } };
