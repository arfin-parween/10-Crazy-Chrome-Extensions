// End-to-end test: runs the real content script on demo/index.html inside
// headless Chrome and checks the resulting page.
//
//   node test/run.mjs                 run the checks
//   node test/run.mjs --shots <dir>   also save before/after screenshots
//
// Set CHROME to your Chrome/Edge path if it is not found automatically.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chrome = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium"
].find((p) => p && existsSync(p));
if (!chrome) {
  console.error("Chrome not found. Set CHROME=/path/to/chrome");
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), "desi-test-"));
const demo = readFileSync(join(root, "demo/index.html"), "utf8");
const src = (f) => pathToFileURL(join(root, f)).href;
// aria-label cases, added to the test page only (off-screen, so the
// screenshots don't change).
const ariaFixture = `
<div style="position:absolute;left:-9999px">
  <button id="a-same" aria-label="Submit">Submit</button>
  <button id="a-icon" aria-label="Settings"><svg width="16" height="16"></svg></button>
  <button id="a-diff" aria-label="Close dialog">Cancel</button>
  <input id="a-input" type="submit" value="Submit" aria-label="Submit">
  <button id="a-space" aria-label="sign   in">Sign in</button>
  <button id="a-plain" aria-label="hello there">Hello there</button>
  <button id="a-edit" aria-label="Cancel">Cancel</button>
  <div id="a-late"></div>
</div>
<script>
  setTimeout(() => {
    document.getElementById("a-late").innerHTML = '<a id="a-link" href="#" aria-label="Log out">Log out</a>';
    document.getElementById("a-edit").textContent = "Hello world"; // page relabels a swapped button
  }, 1000);
</script>`;
const preview = demo.replace(
  "</body>",
  ariaFixture + "\n" + ["test/chrome-stub.js", "dictionary.js", "content.js"]
    .map((f) => `<script src="${src(f)}"></script>`)
    .join("\n") + "\n</body>"
);
const previewPath = join(work, "preview.html");
writeFileSync(previewPath, preview);
const plainPath = join(work, "plain.html");
writeFileSync(plainPath, demo);

function run(args, url) {
  return execFileSync(
    chrome,
    [
      "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
      "--allow-file-access-from-files", `--user-data-dir=${join(work, "profile")}`,
      "--virtual-time-budget=4000", ...args, url
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 24 }
  );
}
const dom = (mode) => run(["--dump-dom"], pathToFileURL(previewPath).href + (mode ? "#" + mode : ""));

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failed++;
}

const mild = dom("mild");
check("button text swapped (Cancel → Rehne do)", mild.includes(">Rehne do</button>"));
check("submit input value swapped", mild.includes('value="Bhej do"'));
check("placeholder swapped (Search → Dhoondo)", mild.includes('placeholder="Dhoondo"'));
check("nav links swapped (Settings → Jugaad)", mild.includes(">Jugaad</a>"));
check("phrase swapped anywhere (Something went wrong)", mild.includes("Kuch toh gadbad hai"));
check("error label swapped", mild.includes("<b>Arre yaar</b>"));
check("text added after load swapped (Success → Ho gaya!)", mild.includes(">Ho gaya!</div>"));
check("mild leaves single words in long prose alone", mild.includes("You can now save drafts, share them"));
check("phrase inside prose still swapped (try again)", mild.includes("please phir se try karo or contact help"));
check("longer phrase wins over single word (Welcome back)", mild.includes(">Aa gaye wapas</h2>"));
check("code untouched", mild.includes("<code>if (error) submit(form)</code>"));
check("textarea untouched", mild.includes("Text you type stays exactly as you typed it: Submit, Cancel, Error."));
const count = Number((mild.match(/data-desi-count="(\d+)"/) || [])[1] || 0);
check(`badge count reported (${count})`, count > 20);

const aria = (html, id) => (html.match(new RegExp(`id="${id}"[^>]*aria-label="([^"]*)"`)) || [])[1];
check("aria-label follows matching visible text", aria(mild, "a-same") === "Bhej do");
check("aria-label on icon-only button stays English", aria(mild, "a-icon") === "Settings");
check("aria-label that differs from visible text stays", aria(mild, "a-diff") === "Close dialog");
check("aria-label on submit input follows its value", aria(mild, "a-input") === "Bhej do");
check("aria-label match ignores case and spacing", aria(mild, "a-space") === "Andar aao");
check("aria-label left exactly as is when text has no swap", aria(mild, "a-plain") === "hello there");
check("aria-label on element added later follows it", aria(mild, "a-link") === "Nikal lo");
check("page relabel restores the page's own aria-label", aria(mild, "a-edit") === "Cancel");

const full = dom("full");
check("full masala swaps words in prose too", full.includes("You can now sambhal lo drafts, sabko dikhao them"));
check("full masala still leaves code alone", full.includes("<code>if (error) submit(form)</code>"));

const off = dom("off");
check("disabled = page unchanged", off.includes(">Cancel</button>") && !off.includes("Rehne do"));
check("disabled = aria-labels unchanged", aria(off, "a-same") === "Submit" && aria(off, "a-input") === "Submit");

const shotsAt = process.argv.indexOf("--shots");
if (shotsAt > -1) {
  const out = resolve(process.argv[shotsAt + 1] || ".");
  const shot = (url, file) =>
    run([`--screenshot=${join(out, file)}`, "--window-size=1000,760"], url);
  shot(pathToFileURL(plainPath).href, "before.png");
  shot(pathToFileURL(previewPath).href + "#mild", "after.png");
  shot(pathToFileURL(previewPath).href + "#full", "after-full.png");
  console.log(`screenshots saved to ${out}`);
}

rmSync(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
