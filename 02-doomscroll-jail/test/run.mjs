// Tests for Doomscroll Jail.
//   1. Unit: the jail rules, every bank question, and thousands of generated questions.
//   2. End to end: the real content script on demo/index.html in headless Chrome.
//
//   node test/run.mjs                 run everything
//   node test/run.mjs --unit          unit tests only (no Chrome needed)
//   node test/run.mjs --shots <dir>   also save screenshots
//
// Set CHROME to your Chrome/Edge path if it is not found automatically.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : "  → " + detail}`);
}
function section(name) {
  console.log(`\n## ${name}`);
}

// Load the extension's plain scripts into one sandbox, the way Chrome does.
const ctx = vm.createContext({ console, URL, structuredClone });
for (const f of ["config.js", "jail-state.js", "questions.js"]) {
  vm.runInContext(readFileSync(join(root, f), "utf8"), ctx, { filename: f });
}
const { JailState, DJ_BANK, DJ_GENERATORS, djPickQuestion, djCheckAnswer, djSiteFor, djSettings } =
  vm.runInContext("({ JailState, DJ_BANK, DJ_GENERATORS, djPickQuestion, djCheckAnswer, djSiteFor, djSettings })", ctx);

// Seeded random numbers so failures are reproducible.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// ---------------------------------------------------------------- jail rules
section("Jail rules");
{
  const now = new Date(2026, 11, 12, 14, 0).getTime();
  const limit = 600;
  let s = JailState.fresh(now);
  s = JailState.addTime(s, 5, limit);
  check("time adds up", s.usedSeconds === 5 && !s.locked);
  check("a huge tick is capped at 30 s", JailState.addTime(s, 5000, limit).usedSeconds === 35);
  check("negative or junk ticks add nothing", JailState.addTime(s, -50, limit).usedSeconds === 5 && JailState.addTime(s, "x", limit).usedSeconds === 5);

  s = { ...s, usedSeconds: 595 };
  s = JailState.addTime(s, 5, limit);
  check("hitting the limit locks", s.locked && s.lockCount === 1 && s.questionsNeeded === 1);
  check("no time counted while locked", JailState.addTime(s, 5, limit).usedSeconds === 600);

  const wrong = JailState.answer(s, false);
  check("wrong answer stays locked and is counted", wrong.locked && wrong.wrongToday === 1);
  const free = JailState.answer(s, true);
  check("right answer pays bail and resets the budget", !free.locked && free.usedSeconds === 0 && free.bailsToday === 1);
  check("answers while free do nothing", JailState.answer(free, true) === free);

  const needed = [];
  let t = JailState.fresh(now);
  for (let lock = 0; lock < 5; lock++) {
    t = JailState.addTime({ ...t, usedSeconds: limit - 1 }, 5, limit);
    needed.push(t.questionsNeeded);
    while (t.locked) t = JailState.answer(t, true);
  }
  check("sentences get longer: 1, 2, 3, then stay at 3", needed.join(",") === "1,2,3,3,3", needed.join(","));

  let two = JailState.addTime({ ...JailState.fresh(now), lockCount: 1, usedSeconds: 599 }, 5, limit);
  two = JailState.answer(two, true);
  check("sentence #2: one right answer is not enough", two.locked && two.questionsSolved === 1);
  two = JailState.answer(two, false);
  check("a wrong answer keeps earlier progress", two.locked && two.questionsSolved === 1);
  check("sentence #2: second right answer frees you", !JailState.answer(two, true).locked);

  const tomorrow = now + 24 * 3600 * 1000;
  const next = JailState.normalize(s, tomorrow);
  check("a new day unlocks and resets everything", !next.locked && next.usedSeconds === 0 && next.lockCount === 0);
  check("same day keeps state", JailState.normalize(s, now + 1000).locked === true);
  check("missing state starts fresh", JailState.normalize(undefined, now).usedSeconds === 0);
}

// ---------------------------------------------------------------- sites
section("Sites");
{
  const all = djSettings({});
  const site = (u, st = all) => (djSiteFor(u, st) || {}).id || null;
  check("Instagram feed", site("https://www.instagram.com/") === "instagram");
  check("Instagram reels", site("https://www.instagram.com/reels/abc/") === "instagram");
  check("YouTube Shorts", site("https://www.youtube.com/shorts/xyz") === "youtubeShorts");
  check("YouTube Shorts on mobile site", site("https://m.youtube.com/shorts/xyz") === "youtubeShorts");
  check("normal YouTube videos are free", site("https://www.youtube.com/watch?v=abc") === null);
  check("TikTok", site("https://www.tiktok.com/@someone/video/1") === "tiktok");
  check("Facebook Reels", site("https://www.facebook.com/reel/123") === "facebookReels");
  check("Facebook feed is free", site("https://www.facebook.com/") === null);
  check("look-alike domains are free", site("https://notinstagram.com/") === null && site("https://instagram.com.evil.io/") === null);
  check("switched-off site is free", site("https://www.tiktok.com/", djSettings({ sites: { tiktok: false } })) === null);
  check("demo page counts", site("file:///D:/x/02-doomscroll-jail/demo/index.html") === "demo");
}

// ---------------------------------------------------------------- questions
section("Question bank");
{
  const ids = new Set();
  for (const q of DJ_BANK) {
    const where = `${q.id}: ${q.q}`;
    check(`${q.id} has a unique id`, !ids.has(q.id), where);
    ids.add(q.id);
    check(`${q.id} has 4 distinct options`, q.options.length === 4 && new Set(q.options).size === 4, where);
    check(`${q.id} answer index is valid`, Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, where);
    check(`${q.id} has a topic, label and explanation`, ["coding", "stats"].includes(q.topic) && q.label && q.explain, where);
  }
  const coding = DJ_BANK.filter((q) => q.topic === "coding").length;
  const stats = DJ_BANK.filter((q) => q.topic === "stats").length;
  console.log(`  bank: ${coding} coding + ${stats} stats = ${DJ_BANK.length} questions`);
}

section("Generated questions (2,000 per generator)");
{
  const nums = (text) => (text.match(/-?\d+/g) || []).map(Number);
  // Independent re-computation from the question text, not from the generator's code.
  const recompute = {
    "g-mean": (q) => { const xs = nums(q.q); return xs.reduce((a, b) => a + b, 0) / xs.length; },
    "g-median": (q) => { const xs = nums(q.q).sort((a, b) => a - b); return xs[(xs.length - 1) / 2]; },
    "g-range": (q) => { const xs = nums(q.q); return Math.max(...xs) - Math.min(...xs); },
    "g-pct": (q) => { const [a, b] = nums(q.q); return ((b - a) / a) * 100; },
    "g-ev": (q) => nums(q.q)[0] / 6,
    "g-z": (q) => { const [m, sd, x] = nums(q.q); return (x - m) / sd; },
    "g-binary": (q) => parseInt(q.q.match(/binary ([01]+)/)[1], 2),
    "g-rangesum": (q) => { const [a, b] = nums(q.code.match(/range\((.*)\)/)[1]); let t = 0; for (let i = a; i < b; i++) t += i; return t; },
    "g-loop": (q) => { const [n, k] = nums(q.code.match(/i < (\d+); i \+= (\d+)/).slice(1).join(" ")); let c = 0; for (let i = 0; i < n; i += k) c++; return c; },
    "g-filter": (q) => nums(q.code.match(/\[(.*)\]/)[1]).filter((n) => n % 2 === 0).length,
    "g-divmod": (q) => { const [a, b] = nums(q.code); return Math.floor(a / b) + (a % b); }
  };
  const rnd = seeded(42);
  for (const g of DJ_GENERATORS) {
    let bad = null;
    for (let i = 0; i < 2000 && !bad; i++) {
      const q = { type: "number", ...g.make(rnd) };
      if (!Number.isFinite(q.answer)) bad = `answer not a number: ${q.q}`;
      else if (!Number.isInteger(q.answer * 2)) bad = `awkward answer ${q.answer}: ${q.q}`;
      else if (!recompute[g.id]) bad = "no independent check written";
      else if (Math.abs(recompute[g.id](q) - q.answer) > 1e-9) bad = `says ${q.answer}, really ${recompute[g.id](q)}: ${q.q} ${q.code || ""}`;
      else if (!djCheckAnswer(q, String(q.answer))) bad = `its own answer is rejected: ${q.answer}`;
      else if (!q.explain) bad = "no explanation";
    }
    check(`${g.id} answers are right`, !bad, bad);
  }
}

section("Picking and checking answers");
{
  const rnd = seeded(7);
  let mismatch = 0;
  let generated = 0;
  for (let i = 0; i < 3000; i++) {
    const q = djPickQuestion({ coding: true, stats: true }, [], rnd);
    if (q.type === "number") { generated++; continue; }
    const orig = DJ_BANK.find((b) => b.id === q.id);
    if (q.options[q.answer] !== orig.options[orig.answer]) mismatch++;
  }
  check("shuffled options keep the right answer", mismatch === 0, `${mismatch} mismatches`);
  check("about 40% of questions are generated", generated > 1000 && generated < 1400, `${generated}/3000`);

  const statsOnly = Array.from({ length: 500 }, () => djPickQuestion({ coding: false, stats: true }, [], rnd));
  check("topic switch: stats only", statsOnly.every((q) => q.topic === "stats"));
  const codingOnly = Array.from({ length: 500 }, () => djPickQuestion({ coding: true, stats: false }, [], rnd));
  check("topic switch: coding only", codingOnly.every((q) => q.topic === "coding"));

  const recent = DJ_BANK.filter((q) => q.topic === "stats").slice(0, 20).map((q) => q.id);
  const fresh = Array.from({ length: 500 }, () => djPickQuestion({ coding: false, stats: true }, recent, rnd))
    .filter((q) => q.type === "choice");
  check("recently seen questions are skipped", fresh.every((q) => !recent.includes(q.id)));

  const num = { type: "number", answer: -25 };
  check("accepts -25, ' -25 ', '-25%', '-25.0'", ["-25", " -25 ", "-25%", "-25.0"].every((v) => djCheckAnswer(num, v)));
  check("rejects 25, '', 'abc', '-25abc'", ["25", "", "abc", "-25abc"].every((v) => !djCheckAnswer(num, v)));
  check("accepts 3.5 and .5 style decimals", djCheckAnswer({ type: "number", answer: 3.5 }, "3.5") && djCheckAnswer({ type: "number", answer: 0.5 }, ".5"));
  check("multiple choice compares the index", djCheckAnswer({ type: "choice", answer: 2 }, 2) && !djCheckAnswer({ type: "choice", answer: 2 }, 1));
}

// ---------------------------------------------------------------- end to end
const unitOnly = process.argv.includes("--unit");
const chrome = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium"
].find((p) => p && existsSync(p));

if (!unitOnly && !chrome) {
  console.log("\nChrome not found, skipping end-to-end tests. Set CHROME=/path/to/chrome");
} else if (!unitOnly) {
  section("End to end (headless Chrome)");
  // The page must live under .../02-doomscroll-jail/demo/ to count as a jail site.
  const work = mkdtempSync(join(tmpdir(), "dj-test-"));
  const demoDir = join(work, "02-doomscroll-jail", "demo");
  mkdirSync(demoDir, { recursive: true });
  const src = (f) => pathToFileURL(join(root, f)).href;
  const demo = readFileSync(join(root, "demo/index.html"), "utf8");
  const scripts = ["config.js", "jail-state.js", "test/chrome-stub.js", "questions.js", "content.js", "test/driver.js"];
  writeFileSync(join(demoDir, "preview.html"),
    demo.replace("</body>", scripts.map((f) => `<script src="${src(f)}"></script>`).join("\n") + "\n</body>"));
  // A page as strict as YouTube: Trusted Types on (innerHTML throws) and no
  // inline <style> tags allowed.
  writeFileSync(join(demoDir, "strict.html"), `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'; style-src 'self'">
</head><body><video id="player"></video>
${scripts.map((f) => `<script src="${src(f)}"></script>`).join("\n")}
</body></html>`);
  const page = (hash, file = "preview.html") => pathToFileURL(join(demoDir, file)).href + "#" + hash;

  const runChrome = (args, url, budget) =>
    execFileSync(chrome, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
      "--allow-file-access-from-files", `--user-data-dir=${join(work, "profile")}`,
      `--virtual-time-budget=${budget}`, ...args, url
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 24 });

  function scenario(hash, budget = 25000, file) {
    const dom = runChrome(["--dump-dom"], page(hash, file), budget);
    const m = dom.match(/<pre id="dj-results">(.*?)<\/pre>/s);
    if (!m) return {};
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
  }

  let r = scenario("scenario=count&used=0&limit=10");
  check("counts time while the tab is visible", r.afterUsed >= 10 && r.afterUsed <= 13, `used ${r.afterUsed}`);
  check("reports to the background in 5 s ticks", r.ticks >= 2, `${r.ticks} ticks`);
  check("not locked before the limit", r.afterLocked === false && r.afterShown === false);

  r = scenario("scenario=lock&used=55&limit=1");
  check("budget runs out → locked", r.beforeLocked === false && r.afterLocked === true);
  check("jail overlay appears", r.afterShown === true);
  check("page scrolling is frozen", r.afterOverflow === "hidden");
  check("videos are muted", r.afterMuted === true);
  check("a bail question is shown", r.hasQuestion === true);
  check("first sentence asks for 1 answer", /answer 1 question correctly/.test(r.progressText || ""), r.progressText);

  r = scenario("scenario=solve&locked=1&lockCount=1&limit=10&used=600");
  check("right answer says Sahi jawab", /Sahi jawab/.test(r.feedback || ""), r.feedback);
  check("bail paid → unlocked, budget reset", r.afterLocked === false && r.afterUsed <= 2 && r.afterBails === 1, JSON.stringify(r));
  check("overlay gone, scrolling and sound back", r.afterShown === false && r.afterOverflow === "" && r.afterMuted === false);
  check("'Bail paid' message shows", /Bail paid/.test(r.pill || ""), r.pill);

  r = scenario("scenario=sentence&locked=1&lockCount=2&limit=10&used=600");
  check("sentence #2 needs 2 answers", r.startNeeded === 2);
  check("after 1 right answer: still locked, 1 dot filled, new question", r.midLocked && r.midSolved === 1 && r.doneDots === 1 && r.newQuestion, JSON.stringify(r));
  check("after 2 right answers: free", r.endLocked === false && r.endShown === false);

  r = scenario("scenario=wrong&locked=1&lockCount=1&limit=10&used=600", 30000);
  check("wrong answer says Galat and shows the answer", /Galat! The answer is/.test(r.feedback || ""), r.feedback);
  check("wrong answer is counted, still locked", r.afterWrong === 1 && r.afterLocked === true);
  check("answers are disabled during the cooldown", r.inputsDisabled === true);
  check("can't answer during the cooldown", r.bailsDuringCooldown === 0);
  check("new question after 15 s", r.newQuestion === true && r.inputsEnabledAgain === true && r.stillLocked === true);

  r = scenario("scenario=tamper&locked=1&lockCount=1&limit=10&used=600");
  check("mouse wheel scrolling is blocked", r.wheelBlocked === true);
  check("arrow keys (next Short) are blocked", r.keyBlocked === true);
  check("deleting the overlay in DevTools → it comes back", r.removed === true && r.remounted === true);
  check("unmuting a video → muted again", r.remutedVideo === true);
  check("'Close this tab' asks the background to close it", r.closeTabSent === true);

  r = scenario("scenario=strict&locked=1&lockCount=1&limit=10&used=600", 25000, "strict.html");
  check("works on a strict page like YouTube (Trusted Types + CSP)", r.lockedShown === true && r.hasQuestion === true, JSON.stringify(r));
  check("styles still load under a strict CSP", r.cellBg === "rgb(27, 30, 38)", r.cellBg);
  check("can still pay bail on a strict page", r.afterLocked === false && r.afterShown === false);
  check("no script errors on a strict page", r.errors && r.errors.length === 0, JSON.stringify(r.errors));

  const shotsAt = process.argv.indexOf("--shots");
  if (shotsAt > -1) {
    const out = resolve(process.argv[shotsAt + 1] || ".");
    mkdirSync(out, { recursive: true });
    const shot = (hash, file) => runChrome([`--screenshot=${join(out, file)}`, "--window-size=1100,800"], page(hash), 4000);
    shot("used=0&limit=10", "feed.png");
    shot("used=570&limit=10", "warning.png");
    shot("locked=1&lockCount=1&limit=10&used=600", "jail.png");
    shot("locked=1&lockCount=3&limit=10&used=600&bails=2", "jail-sentence-3.png");
    shot("scenario=wrong-shot&locked=1&lockCount=1&limit=10&used=600", "jail-wrong.png");
    console.log(`screenshots saved to ${out}`);
  }
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
