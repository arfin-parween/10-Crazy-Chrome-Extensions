// Page tests: the real content script, background, SDK and options page in
// headless Chrome, against the mock server. Called from test/run.mjs.
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function pageTests({ chromeBin, mock, check, section, json, walkthrough, answer, shots }) {
  section("Pages (headless Chrome, real background + SDK + content script)");
  const work = mkdtempSync(join(tmpdir(), "etr-test-"));
  // Async, so the mock server keeps answering while Chrome runs.
  const runChrome = (args, url, budget, size = "1280,900") =>
    new Promise((res, rej) =>
      execFile(chromeBin, [
        "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
        `--user-data-dir=${join(work, "profile")}`, `--window-size=${size}`,
        `--virtual-time-budget=${budget}`, ...args, url
      ], { encoding: "utf8", maxBuffer: 1 << 26 }, (err, out) => (err ? rej(err) : res(out))));
  async function scenario(path, hash, budget = 20000) {
    mock.reset({ cache: true });
    const out = await runChrome(["--dump-dom"], `${mock.url}${path}#${hash}`, budget);
    const m = out.match(/<pre id="etr-results">(.*?)<\/pre>/s);
    const r = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) : { missing: true, errors: ["no results"] };
    if (process.env.DEBUG) console.log(path, hash, JSON.stringify(r).slice(0, 2000));
    return r;
  }
  const SHOP = "/demo/tiny-shop";

  let r = await scenario(SHOP, "run=explain");
  check("repo page: a 🗺 Explain this repo button", r.button === "🗺 Explain this repo", r.button);
  check("clicking it opens the panel and moves focus into it", r.statusAtStart === "Looking up demo/tiny-shop on GitHub…" && r.focusAfterOpen === "close", `${r.statusAtStart} ${r.focusAfterOpen}`);
  check("no questions while the walkthrough is being written", r.askDisabledWhileBusy === true);
  check("each step shows in the status line", json(r.statuses) === json(["Looking up demo/tiny-shop on GitHub…", "Reading the file tree of main…", "Downloading 10 key files…", "Claude Opus 5.5 is reading 10 files and a tree of 20 files…"]), json(r.statuses));
  check("the walkthrough shows up while it's still streaming", r.streamingShown === true);
  check("rendered: the seven section headings", json(r.headings) === json(["🗺 In one breath", "🏗 The architecture", "🧭 Map", "🔄 How it works", "🚪 Where to start", "🧪 Run it", "⚠️ Watch out for"]), json(r.headings));
  check("the header names the repo and branch", r.title === "demo/tiny-shop · main", r.title);
  check("paths are links to the files on GitHub", r.links >= 20 && r.hrefs.includes("https://github.com/demo/tiny-shop/blob/main/src/app.js") && r.hrefs.includes("https://github.com/demo/tiny-shop/tree/main/src/routes"), `${r.links} ${json(r.hrefs.slice(0, 3))}`);
  check("a bare file name links to the one file with that name", r.linkTexts.includes("index.html") && r.hrefs[r.linkTexts.indexOf("index.html")] === "https://github.com/demo/tiny-shop/blob/main/public/index.html");
  check("a path that isn't in the repo is marked, not linked", json(r.missing) === json(["src/session/store.js (not found in this repo)"]), json(r.missing));
  check("names that aren't paths stay plain code", ["npm start", "Map", "x-user", "app.js", "GET /api/products"].every((c) => r.plainCode.includes(c)), json(r.plainCode));
  check("the code blocks are kept", r.codeBlocks === 2);
  check("a line counts the links", r.linksNote === "🔗 13 paths link to real files · ⚠ 1 path isn't in this repo", r.linksNote);
  check("what Claude read, file by file", r.readSummary === "What Claude read: 10 files and a tree of 20" && r.readItems[0] === "README.md" && r.readItems.length === 10, `${r.readSummary} ${json(r.readItems)}`);
  check("footer: model, tokens with the cache write, cost", /^Claude Opus 5\.5 · [\d,]+ in, 850 out · about \$0\.\d\d$/.test(r.meta), r.meta);
  check("Ask and Copy are ready once it's done", r.askEnabled && r.copyShown);
  check("the request went to the API with the key, fallbacks and cache marker", r.request && r.request.headers.authorization === "Bearer sk-ant-test-ok" && r.request.body.fallbacks === "default" && r.request.body.messages[0].content[0].cache_control.type === "ephemeral");
  check("GitHub was asked twice", r.gh && r.gh.length === 2, json(r.gh));
  check("Escape closes the panel and focus goes back to the button", r.closedByEscape && r.focusAfterClose === "fab", `${r.closedByEscape} ${r.focusAfterClose}`);
  check("repo page: no script errors", r.errors && r.errors.length === 0, json(r.errors));

  r = await scenario(SHOP, "run=cached");
  check("opening it again shows the saved walkthrough, free", /^Saved on [\w ,]+\d{4} · free · Claude Opus 5\.5 first cost about \$0\.\d\d\. Explain again for a fresh one\.$/.test(r.meta), r.meta);
  check("…with no new calls to GitHub or Claude", r.newCalls && r.newCalls.gh === 0 && r.newCalls.api === 0, json(r.newCalls));
  check("…and its links, files and sections", r.links >= 20 && r.missing === 1 && r.readItems === 10 && r.headings === 7 && r.askEnabled, json(r));

  r = await scenario(SHOP, "run=again");
  check("Explain again clears the panel and asks afresh", r.clearedOnAgain && r.requests === 2 && r.headings === 7, json(r));
  check("…and the repo material comes from the prompt cache", r.secondHitCache === true && / \([\d,]+ from cache\)/.test(r.meta), r.meta);

  r = await scenario(SHOP, "run=ask");
  check("a follow-up: the question and its answer show under the walkthrough", r.question === "Where is auth handled?" && r.answer.replace(/\s+/g, " ").includes("Auth is one small middleware, src/middleware/auth.js."), `${r.question} | ${r.answer}`);
  check("…its paths are links too", json(r.answerLinks) === json(["https://github.com/demo/tiny-shop/blob/main/src/middleware/auth.js", "https://github.com/demo/tiny-shop/blob/main/src/app.js"]), json(r.answerLinks));
  check("…its cost, mostly read from the cache", /^[\d,]+ in \([\d,]+ from cache\), 850 out · (about \$0\.\d\d|less than 1¢)$/.test(r.answerMeta), r.answerMeta);
  check("a question sent while one is running is ignored", r.itemsWhileBusy === 1, String(r.itemsWhileBusy));
  check("…and the answer is remembered for the next question", r.history === 1);
  check("a second question carries the first one with it", r.secondAsk.includes("<earlier_question>Where is auth handled?</earlier_question>") && r.secondAsk.endsWith("Question: And the database?"));
  check("every follow-up hits the cache; GitHub is asked only once", json(r.cacheHits) === "[false,true,true]" && r.ghCalls === 2, `${json(r.cacheHits)} gh=${r.ghCalls}`);
  check("a blank question isn't sent", r.items === 2 && r.blankAsked === false && r.errors.length === 0, json(r.errors));

  r = await scenario(SHOP, "key=html&run=html");
  check("HTML written by the model is shown as text, never run", r.shownAsText && r.imgs === 0 && r.pwned === false && r.scripts === 0, json(r));

  r = await scenario(SHOP + "/tree/main/src", "run=present");
  check("folder pages get the button too", r.button === true && r.page === "demo/tiny-shop", json(r));
  r = await scenario(SHOP + "/blob/main/README.md", "run=present");
  check("file pages don't (that's Roast My Code's spot)", r.button === false, json(r));

  r = await scenario(SHOP + "/issues", "run=spa");
  check("GitHub's page changes without reloads: the button follows", r.onIssues === false && r.afterPushToHome === true && r.afterPushToFile === false && r.afterPushToFolder === true, json(r));

  const errorCases = [
    ["no key", SHOP, "key=none", (x) => /Add your Anthropic API key/.test(x.error) && x.action === "Open settings" && x.optionsOpened === 1 && x.apiCalls === 0 && x.ghCalls === 0],
    ["wrong key", SHOP, "key=bad", (x) => /didn't accept your API key/.test(x.error) && x.optionsOpened === 1],
    ["rate limited", SHOP, "key=rate", (x) => /Too many requests/.test(x.error) && !x.action],
    ["overloaded", SHOP, "key=busy", (x) => /Claude is busy/.test(x.error)],
    ["refused", SHOP, "key=refuse", (x) => /declined/.test(x.error) && x.partial === ""],
    ["private repo", "/demo/secret", "", (x) => /can't see this repo.*public repos only/.test(x.error) && x.apiCalls === 0],
    ["GitHub's hourly limit", "/demo/limited", "", (x) => /60 lookups an hour.*It resets at \d{1,2}:\d\d.*Saved walkthroughs still open for free/.test(x.error)],
    ["empty repo", "/demo/empty", "", (x) => /This repo is empty/.test(x.error)]
  ];
  for (const [name, path, hash, ok] of errorCases) {
    r = await scenario(path, `${hash}&run=error`);
    check(`error shown: ${name}`, ok(r) && r.againEnabled && !r.askEnabled && r.errors.length === 0, json(r));
  }

  r = await scenario(SHOP, "key=long&run=cutoff");
  check("a walkthrough cut off at the length limit says so", /cut off at the length limit$/.test(r.meta || ""), r.meta);

  r = await scenario(SHOP, "key=slow&run=close", 8000);
  check("closing mid-walkthrough hides the panel and aborts the API request", r.gotFirstChunk && r.panelHidden && r.aborted === 1, json(r));

  r = await scenario(SHOP + "?strict=1", "run=strict");
  check("works on a page with Trusted Types enforced (like github.com)", r.headings === 7 && r.links >= 20 && r.styled === "fixed" && r.errors.length === 0, json(r));

  r = await scenario("/__options", "key=none");
  check("settings: three models with prices", r.models && r.models.length === 3 && r.models[0].includes("Claude Opus 5.5") && r.models[0].includes("$4 in / $20 out") && r.models[2].includes("$0.10 in / $0.50 out"), json(r.models));
  check("settings: who it's for, and the language", json(r.audiences) === json(["I write code", "I'm new to code"]) && json(r.languages) === json(["English", "Hinglish"]), json([r.audiences, r.languages]));
  check("settings: defaults are picked", r.defaults === "claude-opus-5-5,developer,english", r.defaults);
  check("settings: no key yet", r.noKeyStatus === "No key yet. Walkthroughs need one." && r.forgetHidden);
  check("settings: an empty key isn't saved", r.empty.stored === null && r.empty.status === "Paste a key first.");
  check("settings: a wrong key is checked and not saved", r.bad.stored === null && r.bad.kind === "bad" && /didn't accept/.test(r.bad.status), json(r.bad));
  check("settings: a good key is checked and saved", r.good.stored === "sk-ant-test-ok" && r.good.kind === "ok" && r.forgetShown, json(r.good));
  check("settings: model, reader and language are saved", json(r.savedSettings) === json({ model: "claude-haiku-5-5", language: "hinglish", audience: "beginner" }), json(r.savedSettings));
  check("settings: Show reveals the key and says so", r.shownType === "text" && r.showPressed === "true" && r.hiddenType === "password");
  check("settings: Remove key deletes it", r.afterForget.stored === null && r.afterForget.field === "" && /removed/.test(r.afterForget.status));
  check("settings: each check is a free model lookup", json(r.checks) === json(["sk-ant-test-bad", "sk-ant-test-ok"]), json(r.checks));
  check("settings: no script errors", r.errors.length === 0, json(r.errors));

  if (shots) {
    mkdirSync(shots, { recursive: true });
    const shot = async (path, hash, file, budget, size) => {
      mock.reset({ cache: true });
      await runChrome([`--screenshot=${join(shots, file)}`, "--force-device-scale-factor=2"], `${mock.url}${path}#${hash}`, budget, size);
    };
    await shot(SHOP, "shot=walkthrough", "walkthrough.png", 12000, "1280,900");
    await shot(SHOP, "shot=ask", "ask.png", 15000, "1280,900");
    await shot(SHOP, "shot=button", "button.png", 2000, "1280,720");
    await shot("/__options", "key=none&shot=1", "settings.png", 2000, "720,1240");
    console.log(`screenshots saved to ${shots}`);
  }
  rmSync(work, { recursive: true, force: true });
}
