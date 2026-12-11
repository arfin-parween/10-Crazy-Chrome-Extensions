// Tests for Mom Mode.
//   1. Unit: Mummy's rules, bedtime maths, every line, and voice picking.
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
const section = (name) => console.log(`\n## ${name}`);

const ctx = vm.createContext({ console });
for (const f of ["lines.js", "mom-state.js"]) vm.runInContext(readFileSync(join(root, f), "utf8"), ctx, { filename: f });
const { MomState, MOM_LINES, MOM_BUTTONS, momFill, momPickLine, momPickVoice } =
  vm.runInContext("({ MomState, MOM_LINES, MOM_BUTTONS, momFill, momPickLine, momPickVoice })", ctx);

const at = (h, m = 0, day = 12) => new Date(2026, 11, day, h, m).getTime();
const day = MomState.settings({ limitMinutes: 60, bedtimeOn: true, bedtime: "23:30" });

// ---------------------------------------------------------------- rules
section("Mummy's rules");
{
  // Browse 59 minutes in the afternoon: nothing. Minute 60: she shows up.
  let s = MomState.fresh(at(14));
  for (let i = 1; i < 60; i++) s = MomState.tick(s, { now: at(14, i), active: true, settings: day }).state;
  check("59 minutes: no Mummy yet", s.streakMinutes === 59 && s.level === 0);
  let r = MomState.tick(s, { now: at(15), active: true, settings: day });
  s = r.state;
  check("minute 60: Mummy appears at level 1", s.level === 1 && r.spoke && r.spoke.kind === "nag");
  check("level 1 uses a gentle daytime line", MOM_LINES.day[1].some((l) => l.id === s.say.id) && s.say.night === false);
  check("her line mentions the real minutes", !/\{mins\}/.test(s.say.text));
  check("visit is counted", s.stats.visits === 1);

  r = MomState.tick(s, { now: at(15, 1), active: true, settings: day });
  check("ignored, she waits (no new line)", r.state.level === 1 && r.spoke === null);

  s = MomState.snooze(s, at(15, 1), day).state;
  check("snooze: hidden for 5 minutes", MomState.view(s, at(15, 2)) === null && s.stats.snoozes === 1);
  check("snooze reply is a snooze line", s.say.kind === "snooze");
  for (let i = 2; i <= 5; i++) s = MomState.tick(s, { now: at(15, i), active: true, settings: day }).state;
  check("during the snooze: still hidden", s.level === 1 && MomState.view(s, at(15, 5)) === null);
  r = MomState.tick(s, { now: at(15, 6), active: true, settings: day });
  s = r.state;
  check("snooze over: back at level 2", s.level === 2 && r.spoke && MomState.view(s, at(15, 6)) === "nag");
  check("level 2 uses a stern line", MOM_LINES.day[2].some((l) => l.id === s.say.id));

  s = MomState.snooze(s, at(15, 6), day).state;
  s = MomState.tick(s, { now: at(15, 12), active: true, settings: day }).state;
  check("second snooze over: level 3", s.level === 3);
  s = MomState.snooze(s, at(15, 12), day).state;
  s = MomState.tick(s, { now: at(15, 18), active: true, settings: day }).state;
  check("level 3 is the max", s.level === 3);

  r = MomState.startBreak(s, at(15, 18), day);
  s = r.state;
  check("break: Mummy is happy, streak reset", s.level === 0 && s.streakMinutes === 0 && s.stats.breaks === 1);
  check("break lasts 5 minutes in the day", s.breakUntil === at(15, 23));
  check("break shows the break view", MomState.view(s, at(15, 20)) === "break");
  check("break reply is a happy line", r.spoke.kind === "break" && MOM_LINES.breakDay.some((l) => l.id === r.spoke.id));
  s = MomState.tick(s, { now: at(15, 20), active: true, settings: day }).state;
  check("no counting during a break", s.streakMinutes === 0 && s.breakUntil);
  s = MomState.tick(s, { now: at(15, 23), active: true, settings: day }).state;
  check("break over: counting restarts", !s.breakUntil && s.streakMinutes === 1 && s.level === 0 && s.say === null);
}
{
  let s = { ...MomState.fresh(at(15)), streakMinutes: 70, level: 2 };
  s = MomState.tick(s, { now: at(15, 1), active: false, settings: day }).state;
  check("idle 5+ min counts as a break: she calms down", s.streakMinutes === 0 && s.level === 0);

  let b = MomState.startBreak({ ...MomState.fresh(at(15)), level: 1 }, at(15), day).state;
  b = MomState.endBreakEarly(b, at(15, 1), day).state;
  check("'Kaam urgent hai' ends the break but counts as a snooze", !b.breakUntil && b.level === 1 && b.snoozedUntil === at(15, 6) && b.stats.snoozes === 1);
  b = MomState.tick(b, { now: at(15, 6), active: true, settings: day }).state;
  check("...so she comes back at level 2", b.level === 2);

  const sum = MomState.summon(MomState.fresh(at(15)), at(15), day);
  check("'Call Mummy now' brings her at level 1", sum.state.level === 1 && sum.spoke);
  check("calling her while she's angry keeps her angry", MomState.summon({ ...MomState.fresh(at(15)), level: 3 }, at(15), day).state.level === 3);
  check("snooze or break with no Mummy does nothing", MomState.snooze(MomState.fresh(at(15)), at(15), day).state.snoozedUntil === null && MomState.startBreak(MomState.fresh(at(15)), at(15), day).state.breakUntil === null);

  const old = { ...MomState.fresh(at(23, 50, 11)), stats: { visits: 4, snoozes: 3, breaks: 1 }, streakMinutes: 40, level: 2 };
  const n = MomState.normalize(old, at(0, 10, 12));
  check("midnight resets today's stats only", n.stats.visits === 0 && n.streakMinutes === 40 && n.level === 2);
}

section("Bedtime");
{
  const night = (h, m, bedtime = "23:30", on = true) => MomState.isNight(at(h, m), { bedtimeOn: on, bedtime });
  check("23:29 is not night", !night(23, 29));
  check("23:30 is night", night(23, 30));
  check("2:00 is night", night(2, 0));
  check("5:59 is night", night(5, 59));
  check("6:00 is morning", !night(6, 0));
  check("bedtime 01:00: 00:30 is not night", !night(0, 30, "01:00"));
  check("bedtime 01:00: 01:30 is night", night(1, 30, "01:00"));
  check("bedtime switched off: never night", !night(2, 0, "23:30", false));

  let s = { ...MomState.fresh(at(23, 40)), streakMinutes: 5 };
  const r = MomState.tick(s, { now: at(23, 41), active: true, settings: day });
  check("after bedtime she shows up even after 6 minutes", r.state.level === 1 && r.state.say.night === true);
  check("night line is a bedtime line", MOM_LINES.night[1].some((l) => l.id === r.state.say.id));
  check("{time} is filled in", !/\{time\}/.test(r.state.say.text));
  const b = MomState.startBreak(r.state, at(23, 42), day).state;
  check("'good night' break lasts until 6:00 next morning", b.breakUntil === at(6, 0, 13));
  check("good night reply is a night line", MOM_LINES.breakNight.some((l) => l.id === b.say.id));
  check("next wake from 03:00 is 06:00 same day", MomState.nextWake(at(3, 0)) === at(6, 0));
  check("next wake from exactly 06:00 is tomorrow", MomState.nextWake(at(6, 0)) === at(6, 0, 13));
  check("clock is 12-hour, like she'd say it", MomState.clock(at(0, 5)) === "12:05" && MomState.clock(at(23, 40)) === "11:40" && MomState.clock(at(9, 0)) === "9:00");
}

section("Lines");
{
  const all = [];
  for (const mood of ["day", "night"]) {
    for (const lvl of [1, 2, 3]) {
      check(`${mood} level ${lvl} has at least 3 lines`, MOM_LINES[mood][lvl].length >= 3);
      all.push(...MOM_LINES[mood][lvl]);
    }
  }
  for (const k of ["breakDay", "breakNight", "snooze", "urgent"]) {
    check(`${k} has lines`, MOM_LINES[k].length >= 1);
    all.push(...MOM_LINES[k]);
  }
  check("line ids are unique", new Set(all.map((l) => l.id)).size === all.length);
  const vars = (t) => (t.match(/\{\w+\}/g) || []).sort().join();
  for (const l of all) {
    check(`${l.id}: Hindi version is in Devanagari`, /[\u0900-\u097F]/.test(l.hi), l.hi);
    check(`${l.id}: screen text is Roman script`, !/[\u0900-\u097F]/.test(l.text), l.text);
    check(`${l.id}: same placeholders in both`, vars(l.text) === vars(l.hi), `${l.text} | ${l.hi}`);
  }
  check("fill replaces placeholders", momFill("{mins} min at {time}", { mins: 61, time: "2:10" }) === "61 min at 2:10");
  let repeats = 0;
  let last = null;
  for (let i = 0; i < 1000; i++) {
    const l = momPickLine(MOM_LINES.day[1], {}, last);
    if (l.id === last) repeats++;
    last = l.id;
  }
  check("never says the same line twice in a row", repeats === 0);
  check("day and night have both buttons", ["day", "night"].every((m) => MOM_BUTTONS[m].snooze && MOM_BUTTONS[m].rest));
}

section("Voice");
{
  const v = (voiceName, lang) => ({ voiceName, lang });
  const list = [v("Google US English", "en-US"), v("Microsoft Hemant - Hindi (India)", "hi-IN"), v("Google हिन्दी", "hi-IN"), v("Microsoft Heera - English (India)", "en-IN")];
  let p = momPickVoice(list);
  check("prefers a female Hindi voice", p.voice.voiceName === "Google हिन्दी" && p.useHindi);
  p = momPickVoice([v("Microsoft Hemant - Hindi (India)", "hi-IN"), v("Google US English", "en-US")]);
  check("any Hindi voice beats English", p.voice.voiceName.includes("Hemant") && p.useHindi);
  p = momPickVoice([v("Google US English", "en-US"), v("Microsoft Heera - English (India)", "en_IN")]);
  check("no Hindi: Indian English, speaking the Roman text", p.voice.voiceName.includes("Heera") && !p.useHindi);
  p = momPickVoice([]);
  check("no voices at all: no crash", p.voice === null && !p.useHindi);
}

// ---------------------------------------------------------------- end to end
const chrome = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium"
].find((p) => p && existsSync(p));

if (process.argv.includes("--unit")) {
  // skip
} else if (!chrome) {
  console.log("\nChrome not found, skipping end-to-end tests. Set CHROME=/path/to/chrome");
} else {
  section("End to end (headless Chrome)");
  const work = mkdtempSync(join(tmpdir(), "mom-test-"));
  const src = (f) => pathToFileURL(join(root, f)).href;
  const scripts = ["lines.js", "mom-state.js", "test/chrome-stub.js", "content.js", "test/driver.js"]
    .map((f) => `<script src="${src(f)}"></script>`).join("\n");
  writeFileSync(join(work, "preview.html"), readFileSync(join(root, "demo/index.html"), "utf8").replace("</body>", scripts + "\n</body>"));
  writeFileSync(join(work, "plain.html"), readFileSync(join(root, "demo/index.html"), "utf8"));
  // As strict as YouTube: Trusted Types on, no inline <style>.
  writeFileSync(join(work, "strict.html"), `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'; style-src 'self'">
</head><body><video id="player"></video>\n${scripts}\n</body></html>`);
  const page = (hash, file = "preview.html") => pathToFileURL(join(work, file)).href + "#" + hash;
  const runChrome = (args, url, budget) =>
    execFileSync(chrome, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
      "--allow-file-access-from-files", `--user-data-dir=${join(work, "profile")}`,
      `--virtual-time-budget=${budget}`, ...args, url
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 24 });
  function scenario(hash, file, budget = 15000) {
    const m = runChrome(["--dump-dom"], page(hash, file), budget).match(/<pre id="mom-results">(.*?)<\/pre>/s);
    const r = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")) : {};
    if (process.env.DEBUG) console.log(hash, JSON.stringify(r));
    return r;
  }

  let r = scenario("scenario=none&level=0");
  check("no Mummy when she's not due", r.startView === null);

  r = scenario("scenario=nag&level=1");
  check("level 1: she slides in", r.startView === "nag" && /showing/.test(r.startClasses));
  check("she says her line", /minute se screen pe ho/.test(r.startLine || ""), r.startLine);
  check("level 1 dims the page a little", Math.abs(r.dim - 0.45) < 0.02, r.dim);
  check("level 1 face is happy, no chappal", r.happyFace === "inline" && r.chappal === "none");
  check("daytime buttons", r.snoozeLabel === "5 min aur, Mummy 🙏" && r.restLabel === "Okay Mummy, break time ☕", `${r.snoozeLabel} | ${r.restLabel}`);
  check("the video gets paused", r.pauses >= 1);
  check("scrolling is blocked while she talks", r.wheelBlocked === true);
  check("'5 min aur' sends a snooze", r.snoozeSent === true);
  check("she answers the snooze, then leaves", r.toastView === "toast" && MOM_LINES.snooze.some((l) => l.text === r.toastLine), r.toastLine);
  check("after a few seconds she's gone", r.endView === null && r.hostGone === true);

  r = scenario("scenario=level3&level=3");
  check("level 3: page goes nearly dark", Math.abs(r.dim - 0.88) < 0.02, r.dim);
  check("level 3: angry face and the chappal", r.angryFace === "inline" && r.chappal === "inline");
  const dodged = (r.moves || []).slice(0, 3).every((m) => m !== "none") && new Set(r.moves.slice(0, 3)).size === 3;
  check("level 3: '5 min aur' runs away from the mouse", dodged, JSON.stringify(r.moves));
  check("after 4 dodges it gives up and stays put", r.moves && r.moves[3] === "none" && r.moves[4] === "none" && r.moves[5] === "none", JSON.stringify(r.moves));
  check("...with a new label", r.finalLabel === MOM_BUTTONS.lastChance, r.finalLabel);
  check("...and you can finally click it", r.snoozeSent === true);

  r = scenario("scenario=break&level=1");
  check("'break time' starts a break", r.breakSent && r.breakView === "break");
  check("break: calm face, happy line", r.calmFace === "inline" && MOM_LINES.breakDay.some((l) => l.text === r.breakLine));
  check("break: countdown from 5:00", /^☕ Break: (5:00|4:5\d) left$/.test(r.timer1 || ""), r.timer1);
  check("break: countdown ticks", r.timer2 !== r.timer1, `${r.timer1} → ${r.timer2}`);
  check("break: only 'Kaam urgent hai' is offered", r.urgentShown && r.restHidden);
  check("'Kaam urgent hai' ends the break as a snooze", r.urgentSent && r.afterLevel === 1 && r.afterSnoozed && !r.afterBreak);

  r = scenario("scenario=night&level=1&night=1");
  check("night: bedtime line", MOM_LINES.night[1].some((l) => l.text.split("{")[0] && r.startLine.startsWith(l.text.split("{")[0])), r.startLine);
  check("night buttons", r.snoozeLabel === "Bas 5 min, Mummy 🙏" && r.restLabel === "Okay Mummy, good night 😴");
  check("'good night' locks until 6:00", r.breakView === "break" && /Lights out until 6:00/.test(r.timer || ""), r.timer);

  r = scenario("scenario=strict&level=2", "strict.html");
  check("works on a strict page like YouTube (Trusted Types + CSP)", r.startView === "nag" && !!r.startLine, JSON.stringify(r));
  check("styles still load under a strict CSP", r.bubbleBg === "rgb(255, 255, 255)", r.bubbleBg);
  check("buttons work on a strict page", r.breakView === "break");
  check("no script errors on a strict page", r.errors && r.errors.length === 0, JSON.stringify(r.errors));

  r = scenario("scenario=tamper&level=2");
  check("deleting her in DevTools → she comes back", r.removed && r.remounted);
  check("keyboard scrolling is blocked", r.keyBlocked === true);

  const shotsAt = process.argv.indexOf("--shots");
  if (shotsAt > -1) {
    const out = resolve(process.argv[shotsAt + 1] || ".");
    mkdirSync(out, { recursive: true });
    const shot = (hash, file) => runChrome([`--screenshot=${join(out, file)}`, "--window-size=1100,760"], page(hash), 4000);
    runChrome([`--screenshot=${join(out, "page.png")}`, "--window-size=1100,760"], pathToFileURL(join(work, "plain.html")).href, 2000);
    shot("level=1", "level-1.png");
    shot("level=2", "level-2.png");
    shot("level=3", "level-3.png");
    shot("level=1&night=1", "night.png");
    shot("break=287", "break.png");
    console.log(`screenshots saved to ${out}`);
  }
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
