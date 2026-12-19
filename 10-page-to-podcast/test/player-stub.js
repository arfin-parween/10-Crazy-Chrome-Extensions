// Sets the scene for a player test: the saved job, the key, the settings,
// and a fake speech engine that records what it was asked to say.
//   ?key=ok|none|bad|...  &voices=hi2|hi1|en|none  &job=ok|none|short|restricted|selection
//   &model=  &language=  &length=  &cached=1  &rate=1.3
(() => {
  const q = new URLSearchParams(location.search);
  const key = q.get("key") || "ok";
  const ptpSettings = {};
  for (const k of ["model", "language", "length"]) if (q.has(k)) ptpSettings[k] = q.get(k);

  const article = {
    title: "The bakery that tried a four-day week",
    site: "Small Shop Notes",
    url: "https://smallshop.example/2026/11/bakery-four-day-week",
    from: q.get("job") === "selection" ? "selection" : "page",
    text: "Crumb & Co. is a 40-person bakery in Pune. ".repeat(40).trim(),
    words: 360,
    cut: false
  };
  const jobs = {
    ok: { article },
    selection: { article },
    short: { error: { code: "too-short", words: 42 }, article: { title: "Sign in", url: "https://smallshop.example/login" } },
    restricted: { error: { code: "cant-read" }, article: { title: "Extensions", url: "chrome://extensions/" } }
  };
  const id = location.hash.slice(1);
  const session = {};
  const job = jobs[q.get("job") || "ok"];
  if (job) {
    session["job:" + id] = job;
    session.jobs = [id];
  }
  const local = key === "none" ? {} : { ptpKey: `sk-ant-test-${key}` };
  if (q.has("rate")) local.ptpPlayer = { rate: Number(q.get("rate")) };
  if (q.get("cached")) {
    // The saved episode, as the background would have stored it. (A
    // synchronous load, so it's there before the player asks.)
    const xhr = new XMLHttpRequest();
    xhr.open("GET", "/__ext/test/fixtures/episode.txt", false);
    xhr.send();
    const settings = PodcastCore.settings(ptpSettings);
    local.ptpCache = {
      [PodcastCore.cacheKey(article.url, settings)]: {
        model: settings.model, stop: "end_turn", usage: { input_tokens: 900, output_tokens: 1200 }, cost: 0.0276,
        language: settings.language, text: xhr.responseText, title: "", url: article.url, at: 1
      }
    };
  }

  window.__PTP_API_BASE__ = location.origin;
  window.importScripts = () => {}; // the scripts are <script> tags here
  window.chrome = makeFakeChrome({ local, sync: { ptpSettings }, session });

  // ---------------------------------------------------------------- speech
  const VOICES = {
    hi2: [["Microsoft Swara - Hindi (India)", "hi-IN"], ["Microsoft Madhur - Hindi (India)", "hi-IN"], ["Microsoft Heera - English (India)", "en-IN"], ["Google US English", "en-US"]],
    hi1: [["Google हिन्दी", "hi-IN"], ["Google US English", "en-US"], ["Google UK English Female", "en-GB"]],
    en: [["Microsoft Heera - English (India)", "en-IN"], ["Microsoft Zira - English (United States)", "en-US"], ["Microsoft David - English (United States)", "en-US"]],
    none: []
  }[q.get("voices") || "hi2"].map(([name, lang], i) => ({ name, lang, voiceURI: name, localService: true, default: i === 0 }));

  class FakeUtterance {
    constructor(text) {
      Object.assign(this, { text, voice: null, lang: "", pitch: 1, rate: 1, volume: 1, onend: null, onerror: null, onstart: null });
    }
  }
  const spoken = [];
  const listeners = [];
  let ready = false;
  const synth = {
    queue: [],
    current: null,
    cancels: 0,
    // Like Chrome: the list is empty until the voices have loaded.
    getVoices: () => (ready ? VOICES.slice() : []),
    addEventListener: (type, fn) => type === "voiceschanged" && listeners.push(fn),
    speak(u) {
      this.queue.push(u);
      this.pump();
    },
    pump() {
      if (this.current || !this.queue.length) return;
      const u = (this.current = this.queue.shift());
      spoken.push({ text: u.text, voice: u.voice ? u.voice.name : null, lang: u.lang, pitch: u.pitch, rate: u.rate });
      // Each piece "takes" one real round trip to the mock. (A timer wouldn't
      // do: headless Chrome holds virtual time still while a stream is open.)
      fetch("/__tick").then(() => {
        if (this.current !== u) return;
        this.current = null;
        if (u.onend) u.onend({ type: "end" });
        this.pump();
      });
    },
    // Like Chrome: everything queued or speaking is dropped, and each one
    // gets an "interrupted" error a moment later.
    cancel() {
      this.cancels++;
      const dropped = [this.current, ...this.queue].filter(Boolean);
      this.current = null;
      this.queue = [];
      for (const u of dropped) {
        setTimeout(() => u.onerror && u.onerror({ type: "error", error: "interrupted" }), 0);
      }
    },
    get speaking() {
      return !!this.current;
    }
  };
  setTimeout(() => {
    ready = true;
    listeners.forEach((fn) => fn());
  }, 20);
  window.__PTP_SYNTH__ = synth;
  window.__PTP_UTTER__ = FakeUtterance;
  window.__spoken = spoken;

  // Clipboard and downloads, recorded instead of done.
  window.__copied = [];
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => void window.__copied.push(t) }, configurable: true });
  window.__downloads = [];
  const realClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return realClick.call(this);
    window.__downloads.push({ name: this.download, href: this.href });
  };
})();
