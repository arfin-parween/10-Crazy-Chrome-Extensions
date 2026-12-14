// Tests for Cursor Pet.
//   1. Unit: the movement and nap rules, stats, and the pet drawings.
//   2. Background: the real background.js in Node with a fake chrome.
//   3. Pages: the real content script on demo/index.html in headless Chrome,
//      driven by fake mouse events.
//
//   node test/run.mjs                 run everything
//   node test/run.mjs --unit          unit + background only (no Chrome needed)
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
const read = (f) => readFileSync(join(root, f), "utf8");

// ---------------------------------------------------------------- unit
const unit = vm.createContext({ console, URL });
for (const f of ["pet-state.js", "pets.js"]) vm.runInContext(read(f), unit, { filename: f });
const { PetState, CP_DEFAULTS, CP_SIZES, CP_SPEEDS, CP_WAKE_MS, CP_HAPPY_MS, CP_START_GAP, CP_PETS } =
  vm.runInContext("({ PetState, CP_DEFAULTS, CP_SIZES, CP_SPEEDS, CP_WAKE_MS, CP_HAPPY_MS, CP_START_GAP, CP_PETS })", unit);

const T = 1_000_000;
const view = { w: 1200, h: 800 };
const S = PetState.settings(); // medium, normal speed, naps after 30 s
const STOP = PetState.stopDistance(S);
const input = (extra) => ({ now: T, dt: 0.016, cursor: null, lastActivity: T, poked: false, view, ...extra });
// Run n frames of 1/60 s with the cursor held still.
function run(pet, n, extra = {}, settings = S) {
  let p = pet;
  let now = extra.now ?? T;
  for (let i = 0; i < n; i++) {
    now += 1000 / 60;
    p = PetState.step(p, input({ ...extra, now, dt: 1 / 60, lastActivity: extra.lastActivity ?? now }), settings);
  }
  return p;
}

section("Following the cursor");
{
  const start = PetState.create(100, 700, T);
  let p = PetState.step(start, input({ cursor: { x: 700, y: 700 }, dt: 0.1 }), S);
  check("walks toward the cursor", p.mode === "walk" && p.x > 100 && p.y === 700);
  check("moves at its speed (normal: 240 px/s)", Math.abs(p.x - 100 - CP_SPEEDS.normal * 0.1) < 1e-9, p.x);
  check("faces the way it walks", p.facing === 1);
  check("counts the distance walked", Math.abs(p.walked - 24) < 1e-9);

  p = PetState.step(start, input({ cursor: { x: 700, y: 700 }, dt: 5 }), S);
  check("a long frame (tab switch) is capped at 0.1 s", Math.abs(p.x - 124) < 1e-9, p.x);

  p = run(start, 300, { cursor: { x: 700, y: 700 } });
  check("stops next to the cursor and sits", p.mode === "sit" && Math.abs(700 - p.x - STOP) < 0.01, `${p.mode} ${700 - p.x}`);
  check("never walks onto the cursor", p.x < 700 - STOP + 0.01);
  // On a diagonal, rounding can leave the pet 0.00000000000003 px short of
  // its stop. Without a tolerance it then walks on the spot forever.
  const diagonals = [[56, 606, 600, 300], [300, 300, 700, 555], [1000, 100, 200, 650]];
  const stuck = diagonals.filter(([x, y, cx, cy]) => run(PetState.create(x, y, T), 400, { cursor: { x: cx, y: cy } }).mode !== "sit");
  check("arrives and sits on a diagonal too (no walking on the spot)", stuck.length === 0, JSON.stringify(stuck));

  const sitting = { ...p };
  p = PetState.step(sitting, input({ cursor: { x: 700 + CP_START_GAP - 1, y: 700 } }), S);
  check("a small wiggle doesn't get it up", p.mode === "sit" && p.x === sitting.x);
  p = PetState.step(sitting, input({ cursor: { x: 700 + CP_START_GAP + 2, y: 700 } }), S);
  check("a real move does", p.mode === "walk");

  p = PetState.step({ ...sitting, facing: 1 }, input({ cursor: { x: 100, y: 700 } }), S);
  check("turns around to walk left", p.facing === -1);
  p = PetState.step({ ...sitting, facing: 1, mode: "walk" }, input({ cursor: { x: sitting.x + 1, y: 200 } }), S);
  check("walking straight up keeps its facing", p.facing === 1);

  p = PetState.step(sitting, input({ cursor: null }), S);
  check("cursor left the window: it sits", p.mode === "sit");

  const fast = PetState.settings({ speed: "zoomies" });
  const slow = PetState.settings({ speed: "chill" });
  const dx = (st) => PetState.step(start, input({ cursor: { x: 1000, y: 700 }, dt: 0.1 }), st).x - 100;
  check("zoomies is 4x chill", Math.abs(dx(fast) / dx(slow) - 4) < 1e-9);

  p = run(PetState.create(600, 400, T), 200, { cursor: { x: 0, y: 0 } });
  const half = CP_SIZES.medium / 2;
  check("stays fully on screen", p.x >= half && p.y >= half, `${p.x},${p.y}`);
  p = run(PetState.create(600, 400, T), 200, { cursor: { x: 5000, y: 5000 } });
  check("stays on screen at the far corner too", p.x <= view.w - half && p.y <= view.h - half);

  const big = PetState.settings({ size: "large" });
  check("bigger pet stops further away", PetState.stopDistance(big) > PetState.stopDistance(S));
}

section("Naps");
{
  const awake = { ...PetState.create(500, 500, T), mode: "sit" };
  let p = PetState.step(awake, input({ now: T + 29999, lastActivity: T }), S);
  check("29.999 s idle: still awake", p.mode === "sit" && !p.napped);
  p = PetState.step(awake, input({ now: T + 30000, lastActivity: T }), S);
  check("30 s idle: falls asleep", p.mode === "sleep" && p.napped === true);
  const asleep = p;
  p = PetState.step(asleep, input({ now: T + 40000, lastActivity: T }), S);
  check("a nap is counted once", p.mode === "sleep" && p.napped === false);
  p = PetState.step(asleep, input({ now: T + 40000, lastActivity: T, cursor: { x: 900, y: 500 } }), S);
  check("cursor still but no new activity: keeps sleeping", p.mode === "sleep");

  p = PetState.step(asleep, input({ now: T + 50000, lastActivity: T + 50000, cursor: { x: 900, y: 500 } }), S);
  check("activity wakes it with a stretch", p.mode === "wake" && p.x === 500);
  const waking = p;
  p = PetState.step(waking, input({ now: T + 50000 + CP_WAKE_MS - 1, lastActivity: T + 50000, cursor: { x: 900, y: 500 } }), S);
  check("doesn't move while stretching", p.mode === "wake" && p.x === 500);
  p = PetState.step(waking, input({ now: T + 50000 + CP_WAKE_MS, lastActivity: T + 50000, cursor: { x: 900, y: 500 } }), S);
  check("then follows again", p.mode === "walk" && p.x > 500);

  const quick = PetState.settings({ sleepAfter: 15 });
  check("nap time is a setting", PetState.step(awake, input({ now: T + 15000, lastActivity: T }), quick).mode === "sleep");
}

section("Petting");
{
  const sitting = { ...PetState.create(500, 500, T), mode: "sit" };
  let p = PetState.step(sitting, input({ poked: true }), S);
  check("click: happy", p.mode === "happy" && p.since === T);
  p = PetState.step(p, input({ now: T + CP_HAPPY_MS - 1, cursor: { x: 900, y: 500 } }), S);
  check("stays happy for a moment, even if the cursor moves", p.mode === "happy" && p.x === 500);
  p = PetState.step(p, input({ now: T + CP_HAPPY_MS, cursor: { x: 900, y: 500 } }), S);
  check("then goes back to following", p.mode === "walk");
  const asleep = { ...sitting, mode: "sleep" };
  check("clicking a sleeping pet makes it happy", PetState.step(asleep, input({ poked: true, lastActivity: T }), S).mode === "happy");
}

section("Settings and stats");
{
  check("defaults: Billi, medium, normal, 30 s, on", CP_DEFAULTS.pet === "billi" && S.size === "medium" && S.speed === "normal" && S.sleepAfter === 30 && S.enabled);
  const bad = PetState.settings({ size: "huge", speed: "warp", sleepAfter: 7, pausedSites: "x" });
  check("unknown values fall back to defaults", bad.size === "medium" && bad.speed === "normal" && bad.sleepAfter === 30 && Array.isArray(bad.pausedSites));
  check("sleepAfter from a string", PetState.settings({ sleepAfter: "60" }).sleepAfter === 60);

  let st = PetState.addStats(null, { px: 960, naps: 1, pets: 2 }, T);
  st = PetState.addStats(st, { px: 40, naps: 0, pets: 1 }, T);
  check("stats add up", st.px === 1000 && st.naps === 1 && st.pets === 3);
  check("negative numbers are ignored", PetState.addStats(st, { px: -500, naps: -1 }, T).px === 1000);
  const tomorrow = T + 24 * 3600 * 1000;
  check("stats reset on a new day", PetState.addStats(st, { px: 5 }, tomorrow).px === 5);

  check("96 px is 2.54 cm, so 3780 px is 1.0 m", PetState.distance(3780) === "1.0 m", PetState.distance(3780));
  check("short distances in cm", PetState.distance(960) === "25 cm", PetState.distance(960));
  check("long distances in km", PetState.distance(3780 * 1270) === "1.27 km", PetState.distance(3780 * 1270));
  check("host: www stripped, files grouped", PetState.host("https://www.example.com/a") === "example.com" && PetState.host("file:///C:/a.html") === "local files");
}

section("Pet drawings");
{
  // A tiny fake SVG builder: records tags and classes.
  const fake = (tag, attrs = {}, ...children) => ({ tag, attrs, children });
  const all = (n) => [n, ...(n.children || []).flatMap(all)];
  for (const [id, def] of Object.entries(CP_PETS)) {
    const svg = def.draw(fake);
    const classes = new Set(all(svg).map((n) => n.attrs.class).filter(Boolean));
    check(`${def.name}: is an svg with a viewBox`, svg.tag === "svg" && svg.attrs.viewBox === "0 0 100 100");
    check(`${def.name}: has open and shut eyes`, classes.has("eyes-open") && classes.has("eyes-shut"));
    check(`${def.name}: has a normal and a happy mouth`, classes.has("mouth") && classes.has("mouth-happy"));
    if (def.kind !== "ghost") check(`${def.name}: has legs that take turns`, classes.has("leg-a") && classes.has("leg-b") && classes.has("tail"));
    check(`${def.name}: has a name and an emoji`, typeof def.name === "string" && def.emoji.length > 0);
    check(`${def.name}: no NaN in the drawing`, !JSON.stringify(svg).includes("NaN"));
  }
  check("three pets: Billi, Moti, Bhoot", Object.values(CP_PETS).map((p) => p.name).join() === "Billi,Moti,Bhoot");
}

// ---------------------------------------------------------------- background
section("Background (real background.js, fake chrome)");
const { makeFakeChrome } = await import(pathToFileURL(join(root, "test/fake-chrome.js")).href).then((m) => m.default || m);
{
  const chrome = makeFakeChrome({
    tabs: [
      { id: 1, url: "https://example.com/", active: true },
      { id: 2, url: "file:///C:/notes.html" },
      { id: 3, url: "chrome://extensions/" },
      { id: 4, url: "https://chromewebstore.google.com/detail/x" }
    ]
  });
  const ctx = vm.createContext({ console, URL, Promise, setTimeout, clearTimeout, Date, chrome, importScripts: () => {} });
  vm.runInContext(read("pet-state.js"), ctx, { filename: "pet-state.js" });
  vm.runInContext(read("background.js"), ctx, { filename: "background.js" });
  const settle = async () => {
    for (let i = 0; i < 100; i++) await new Promise((r) => setTimeout(r, 0));
  };

  chrome.__fire("runtime.onInstalled", { reason: "install" });
  await settle();
  const injected = chrome.__log.injected.map((i) => i.tabId).join();
  check("install: the pet goes into open web pages and files", injected === "1,2", injected);
  check("install: the right files, in order", JSON.stringify(chrome.__log.injected[0].files) === '["pet-state.js","pets.js","content.js"]');

  // Three tabs report at the same moment: nothing may be lost.
  await Promise.all([
    chrome.runtime.sendMessage({ type: "cp-stats", px: 100, naps: 1, pets: 0 }),
    chrome.runtime.sendMessage({ type: "cp-stats", px: 200, naps: 0, pets: 2 }),
    chrome.runtime.sendMessage({ type: "cp-stats", px: 300, naps: 1, pets: 1 })
  ]);
  const st = chrome.__areas.local.cpStats;
  check("stats from three tabs at once all count", st && st.px === 600 && st.naps === 2 && st.pets === 3, JSON.stringify(st));
  const other = await chrome.runtime.sendMessage({ type: "something-else" });
  check("other messages are ignored", other === undefined);
}

// ---------------------------------------------------------------- pages
const chromeBin = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium"
].find((p) => p && existsSync(p));

if (process.argv.includes("--unit")) {
  // skip
} else if (!chromeBin) {
  console.log("\nChrome not found, skipping page tests. Set CHROME=/path/to/chrome");
} else {
  section("Pages (headless Chrome)");
  const work = mkdtempSync(join(tmpdir(), "cp-test-"));
  const src = (f) => pathToFileURL(join(root, f)).href;
  const scripts = ["test/fake-chrome.js", "test/chrome-stub.js", "pet-state.js", "pets.js", "content.js", "test/driver.js"]
    .map((f) => `<script src="${src(f)}"></script>`).join("\n");
  const countClicks = `<script>document.addEventListener("click", () => (window.__pageClicks = (window.__pageClicks || 0) + 1));</script>`;
  const demo = read("demo/index.html");
  writeFileSync(join(work, "preview.html"), demo.replace("</body>", countClicks + scripts + "\n</body>"));
  // As strict as YouTube: Trusted Types on, no inline <style>.
  writeFileSync(join(work, "strict.html"), `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'; style-src 'self'">
</head><body><p>strict page</p>\n${scripts}\n</body></html>`);
  // The real popup, with its own files found through <base>.
  writeFileSync(join(work, "popup.html"), read("popup.html").replace("<head>",
    `<head>\n<base href="${pathToFileURL(root).href}/">\n<script src="test/fake-chrome.js"></script>\n<script src="test/popup-driver.js"></script>`));
  const page = (hash, file = "preview.html") => pathToFileURL(join(work, file)).href + "#" + hash;
  const runChrome = (args, url, budget, size = "1100,760") =>
    execFileSync(chromeBin, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
      "--allow-file-access-from-files", `--user-data-dir=${join(work, "profile")}`,
      `--window-size=${size}`, `--virtual-time-budget=${budget}`, ...args, url
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 24 });
  function scenario(hash, file, budget = 12000) {
    const m = runChrome(["--dump-dom"], page(hash, file), budget).match(/<pre id="cp-results">(.*?)<\/pre>/s);
    const r = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) : {};
    if (process.env.DEBUG) console.log(hash, JSON.stringify(r));
    return r;
  }

  let r = scenario("run=follow");
  check("starts sitting in the bottom-left corner", r.startMode === "sit" && r.start && r.start.x === 56 && r.start.y > 600, JSON.stringify(r.start));
  check("walks toward the mouse", r.walkMode === "walk" && r.movedRight && r.movedUp, JSON.stringify(r));
  check("walking: class and leg animation", /\bwalk\b/.test(r.walkClass || "") && r.legsAnimated === "cp-step", `${r.walkClass} ${r.legsAnimated}`);
  check("walking right: the drawing is mirrored", r.facingRight && r.flipped === "scaleX(-1)", r.flipped);
  check("about 240 px/s in a real page", r.speed > 200 && r.speed <= 245, r.speed);
  check("arrives and sits next to the mouse", r.arrivedMode === "sit" && Math.abs(r.arrivedDist - STOP) <= 2, `${r.arrivedMode} ${r.arrivedDist}`);
  check("a tiny wiggle doesn't get it up", r.afterWiggle === "sit", r.afterWiggle);
  check("turns around when the mouse goes left", r.facingLeft && r.unflipped === "", r.unflipped);
  const stats = (r.sent || []).find((m) => m.type === "cp-stats");
  check("distance walked is sent to the background", stats && stats.px > 400, JSON.stringify(r.sent));
  check("follow: no script errors", (r.errors || []).length === 0, JSON.stringify(r.errors));

  r = scenario("run=sleepy&sleepAfter=15", undefined, 22000);
  check("awake while you're moving", r.before === "sit", r.before);
  check("15 s idle: asleep", r.asleep === "sleep", r.asleep);
  check("asleep: zzz, eyes shut", r.zzz === true && r.eyesShutShown === true && r.eyesOpenShown === false);
  check("the nap is counted", r.naps === 1, r.naps);
  check("moving the mouse wakes it with a stretch, in place", r.waking === "wake");
  check("after the stretch it follows again", r.after !== "sleep" && r.after !== "wake" && r.movedAfterWake, `${r.after} ${r.movedAfterWake}`);

  r = scenario("run=poke");
  check("click: happy, 3 hearts, happy mouth", r.mode === "happy" && r.hearts === 3 && r.happyMouth === true, JSON.stringify(r));
  check("the pet counts the click", r.pets === 1);
  check("the click doesn't reach the page", r.clickReachedPage === 0, r.clickReachedPage);
  check("hearts fade and it calms down", r.heartsAfter === 0 && r.after === "sit", `${r.heartsAfter} ${r.after}`);

  r = scenario("run=settings&pet=moti");
  check("chosen pet is drawn (Moti is a pup)", r.kind === "pup" && r.width === "56px", `${r.kind} ${r.width}`);
  check("switching it off removes the pet", r.goneWhenOff === true);
  check("switching back on with a new pet and size", r.backWhenOn && r.kind2 === "ghost" && r.width2 === "72px", `${r.kind2} ${r.width2}`);
  check("hiding it on this site removes it", r.goneWhenPaused === true);

  r = scenario("run=paused&paused=1");
  check("a hidden site never shows the pet", r.gone === true);

  r = scenario("run=edges");
  check("chasing the mouse into a corner: stays on screen", r.x >= 28 && r.y >= 28, `${r.x},${r.y}`);
  check("mouse leaves the window mid-walk: it stops and sits", r.walkingBeforeLeave === "walk" && r.leftWindow === "sit" && r.stayedPut, `${r.walkingBeforeLeave} ${r.leftWindow} ${r.stayedPut}`);

  r = scenario("run=strict", "strict.html");
  check("works on a strict page like YouTube (Trusted Types + CSP)", r.present && r.hasArt && r.mode === "walk", JSON.stringify(r));
  check("styles load under a strict CSP", r.styled === "absolute", r.styled);
  check("no script errors on a strict page", (r.errors || []).length === 0, JSON.stringify(r.errors));

  r = scenario("run=popup", "popup.html", 4000);
  check("popup: three pets, the chosen one pressed", r.pets === "Billi,Moti,Bhoot" && r.pressed === "billi", `${r.pets} ${r.pressed}`);
  check("popup: today's walk in metres, naps and pets", r.stats === "🐾 Billi walked 13.0 m today💤 2 naps · ❤️ petted 7 times", r.stats);
  check("popup: offers to hide on the current site", r.hideShown && r.hideLabel === "Hide on example.com", r.hideLabel);
  check("popup: picking Moti saves it and updates the buttons", r.savedPet === "moti" && r.pressedAfter === "moti" && /Moti walked/.test(r.statsAfter || ""), `${r.savedPet} ${r.pressedAfter}`);
  check("popup: speed, size and nap time are saved", r.savedSpeed === "zoomies" && r.savedSize === "large" && r.savedSleep === 60 && r.keptPet === "moti", JSON.stringify(r));
  check("popup: hide on this site, then show again", JSON.stringify(r.paused) === '["example.com"]' && JSON.stringify(r.unpaused) === "[]", `${JSON.stringify(r.paused)} ${JSON.stringify(r.unpaused)}`);
  check("popup: switching the pet off is saved", r.enabled === false);
  check("popup: no script errors", (r.errors || []).length === 0, JSON.stringify(r.errors));

  const shotsAt = process.argv.indexOf("--shots");
  if (shotsAt > -1) {
    const out = resolve(process.argv[shotsAt + 1] || ".");
    mkdirSync(out, { recursive: true });
    // Small window at 2x, so the pet is big and sharp in the picture.
    const shot = (hash, file, budget) =>
      runChrome([`--screenshot=${join(out, file)}`, "--force-device-scale-factor=2"], page(hash), budget, "880,600");
    shot("shot=walk&pet=billi&size=large", "walk.png", 1800);
    shot("shot=happy&pet=moti&size=large", "happy.png", 4400);
    shot("shot=sleep&pet=bhoot&size=large&sleepAfter=15", "sleep.png", 21000);
    runChrome([`--screenshot=${join(out, "popup.png")}`, "--force-device-scale-factor=2"], page("shot=1", "popup.html"), 1500, "300,470");
    console.log(`screenshots saved to ${out}`);
  }
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
