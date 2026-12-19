// Page tests in headless Chrome, against the mock server. Called from
// test/run.mjs.
//   - extract.js, run in fixture article pages the way executeScript runs it
//   - the real player page with the real background and SDK, and a fake voice
//   - the real options page
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function pageTests({ chromeBin, mock, check, section, json, episode, ARTICLE, P, shots }) {
  const work = mkdtempSync(join(tmpdir(), "ptp-test-"));
  // Async, so the mock server keeps answering while Chrome runs.
  const runChrome = (args, url, budget, size = "1280,900") =>
    new Promise((res, rej) =>
      execFile(chromeBin, [
        "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
        `--user-data-dir=${join(work, "profile")}`, `--window-size=${size}`,
        `--virtual-time-budget=${budget}`, ...args, url
      ], { encoding: "utf8", maxBuffer: 1 << 26 }, (err, out) => (err ? rej(err) : res(out))));
  async function scenario(path, budget = 20000) {
    mock.reset();
    const out = await runChrome(["--dump-dom"], `${mock.url}${path}`, budget);
    const m = out.match(/<pre id="ptp-results"[^>]*>(.*?)<\/pre>/s);
    const r = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) : { missing: true, errors: ["no results"] };
    if (process.env.DEBUG) console.log(path, JSON.stringify(r).slice(0, 3000));
    return r;
  }
  const lines = P.parseScript(episode, true).lines.map((l) => l.text);

  section("Pages: reading articles (the real extract.js in headless Chrome)");
  let r = await scenario("/article/blog", 5000);
  let x = r.result || {};
  check("a blog post: its og:title, site name and address", x.title === ARTICLE.title && x.site === "Small Shop Notes" && x.url.endsWith("/article/blog") && x.from === "page", json([x.title, x.site, x.url]));
  check("…every paragraph of the article, in order, with its subheading", ARTICLE.paragraphs.every((p) => x.text.includes(p)) && x.text.indexOf(ARTICLE.paragraphs[0]) < x.text.indexOf("Who stayed") && x.text.indexOf("Who stayed") < x.text.indexOf(ARTICLE.paragraphs[3]), (x.text || "").slice(0, 200));
  check("…and none of the page around it", !/cookies|Money|Related|Ten bakeries|Share this|comments|Great read|believe the sick|All rights|photo caption/.test(x.text), json(x.text));
  check("…nor text the page hides", !x.text.includes("HIDDEN TEXT"));
  check("…in paragraphs, the byline first", x.text.split("\n\n").length === 11 && x.text.startsWith("By the Small Shop Notes team"), String(x.text.split("\n\n").length));
  check("the whole article goes through the background's check", P.article(x).ok && P.article(x).article.words > 280);
  check("no script errors", r.errors.length === 0, json(r.errors));

  r = await scenario("/article/news", 5000);
  x = r.result || {};
  check("a news page without <article>: the story, not the sidebar", x.text.split("\n\n").length === 5 && x.text.startsWith("The city will run 14 new night bus routes") && !/Most read|Opinion|Sport/.test(x.text), json(x.text));
  check("…title from the <h1>, site from the address", x.title === "City adds 14 night bus routes" && x.site === "127.0.0.1", json([x.title, x.site]));

  r = await scenario("/article/list", 5000);
  x = r.result || {};
  const blocks = (x.text || "").split("\n\n");
  check("lists, quotes and preformatted text, each once", blocks.length === 8 && blocks.filter((b) => b.startsWith("Keep it cut side down")).length === 1 && blocks.filter((b) => b.startsWith("A cold loaf")).length === 1 && blocks.some((b) => b.startsWith("Counter: 1–2 days")), json(blocks));
  check("…a <p> inside a list item isn't read twice", (x.text.match(/Wrap it in a cloth bag/g) || []).length === 1);
  check("…and the site name from og:site_name, the title from <h1>", x.site === "Kitchen Basics" && x.title === "How to store bread so it lasts");

  r = await scenario("/article/short", 5000);
  check("a sign-in page: too little text, which the background then refuses", r.result && P.article(r.result).reason === "too-short", json(r.result));

  r = await scenario("/article/blog?select=2-4", 5000);
  x = r.result || {};
  check("selected text of 80 words or more is read instead of the page", x.from === "selection" && x.text.startsWith(ARTICLE.paragraphs[1].slice(0, 30)) && x.text.includes(ARTICLE.paragraphs[2].slice(0, 30)) && !x.text.includes(ARTICLE.paragraphs[5].slice(0, 30)), json(x.text));
  r = await scenario("/article/blog?select=0-0", 5000);
  check("…but a short selection isn't: the whole article is", r.result && r.result.from === "page" && ARTICLE.paragraphs.every((p) => r.result.text.includes(p)));

  section("Pages: the player (real background + SDK, fake voice)");
  const PLAYER = "/__player";
  r = await scenario(`${PLAYER}?run=play#job-1`);
  check("Play is ready before Claude has finished writing", r.playableWhileStreaming === true && r.doneWhenPlayable === false && r.linesWhenPlayable >= 1, json([r.playableWhileStreaming, r.doneWhenPlayable, r.linesWhenPlayable]));
  check("the status follows along: writing, playing, waiting, done", r.statuses.some((s) => /^Claude is writing the episode… \d+ lines? so far/.test(s)) && r.statuses.some((s) => /^Playing line \d+ of \d+ \(more coming\)\.$/.test(s)) && r.status === "That's the episode. Click any line to hear it again.", json(r.statuses.slice(0, 8)));
  check("when the voice catches up with the writing, it waits for the next line", r.statuses.includes("Waiting for Claude to write the next line…"));
  check("every line is spoken, in order, whole", r.everyLineSaid === true && r.lines === 16, `${r.everyLineSaid} ${r.lines} ${r.spokenCount}`);
  check("Riya and Kabir take turns, with two different Hindi voices", json(r.names) === '["Riya","Kabir"]' && r.sides === "abab" && json(r.voicesByLine) === json(["Microsoft Swara - Hindi (India)", "Microsoft Madhur - Hindi (India)", "Microsoft Swara - Hindi (India)", "Microsoft Madhur - Hindi (India)"]) && r.firstLang === "hi-IN", json([r.names, r.voicesByLine]));
  check("the episode's title from the script; the article below it, linked", r.title === "चार दिन का हफ़्ता, और bakery अब भी चल रही है" && r.docTitle === `${r.title} · Page to Podcast` && r.source === "From The bakery that tried a four-day week · Small Shop Notes" && r.sourceHref === "https://smallshop.example/2026/11/bakery-four-day-week", json([r.title, r.source]));
  check("at the end: every line marked said, the bar full, Play again", r.saidMarks === 16 && r.nowMarks === 0 && r.progress === "100%" && r.playText === "↺ Play again", json([r.saidMarks, r.progress, r.playText]));
  check("the footer: the model and the cost", /^Written by Claude Opus 5\.5 for about \$0\.\d\d\.$/.test(r.cost) && r.footerShown, r.cost);
  check("one API call, with the key and the article", r.apiCalls === 1 && r.request.headers.authorization === "Bearer sk-ant-test-ok" && r.request.body.messages[0].content.includes("Crumb & Co. is a 40-person bakery") && r.request.body.fallbacks === "default");
  check("player: no script errors", r.errors.length === 0, json(r.errors));

  r = await scenario(`${PLAYER}?run=controls#job-1`);
  check("ready once written: the line count and length", /^Ready: 16 lines, about \d+ min\. Press Play\.$/.test(r.readyStatus), r.readyStatus);
  check("Pause stops the voice and keeps the place", r.paused.on === false && r.paused.text === "▶ Resume" && r.paused.cancelled && r.paused.quiet && /^Paused at line \d+ of 16\.$/.test(r.paused.status) && r.silentWhilePaused, json(r.paused));
  check("Resume starts that line again", r.resumedAtSameLine === true);
  check("clicking a line plays it, and marks it", r.jumped === true && r.ariaCurrent === "true");
  check("next and previous", r.next === true && r.prev === true);
  check("speed: used at once and remembered", r.rateUsed === 1.3 && r.rateSaved === 1.3, json([r.rateUsed, r.rateSaved]));
  check("a voice picked for Kabir: used and remembered", r.voiceBUsed === true && r.voiceSaved === "Microsoft Heera - English (India)");
  check("keys: Space pauses, arrows move, Enter on a line plays it", r.spacePaused && r.arrowMoved && r.arrowBack && r.enterOnLine, json([r.spacePaused, r.arrowMoved, r.arrowBack, r.enterOnLine]));
  check("Copy script: the title, the source, each line by name", r.copied.startsWith("चार दिन का हफ़्ता, और bakery अब भी चल रही है\nFrom: The bakery that tried a four-day week (https://smallshop.example/2026/11/bakery-four-day-week)\n\nRiya: नमस्ते") && r.copied.split("\n").length === 19 && r.copyLabel === "Copied ✓", r.copied.slice(0, 160));
  check("Download .txt: the same text, named after the episode", r.downloadSame === true && r.downloadName === "चार-दिन-का-हफ़्ता-और-bakery-अब-भी-चल-रही-है.txt", r.downloadName);
  check("Make again clears the page and asks Claude afresh", r.clearedOnAgain === true && r.callsAfterAgain === 2 && r.linesAfterAgain === 16, json([r.clearedOnAgain, r.callsAfterAgain, r.linesAfterAgain]));
  check("controls: no script errors", r.errors.length === 0, json(r.errors));

  r = await scenario(`${PLAYER}?run=wait&cached=1#job-1`);
  check("a saved episode plays at once, free, without asking Claude", r.apiCalls === 0 && r.lines === 16 && /^Saved episode, so playing it again was free\./.test(r.cost) && r.title.startsWith("चार दिन"), json([r.apiCalls, r.lines, r.cost]));

  r = await scenario(`${PLAYER}?run=wait&language=english&length=short#job-1`);
  check("English: Maya and Sam, in the script and the voice picker", json(r.names) === '["Maya","Sam"]' && json(r.namesInPicker) === '["Maya","Sam"]' && r.title === "Four days, same bread" && r.lines === 8, json([r.names, r.title]));
  check("…a short English episode was asked for", r.request.body.system.includes("Write in English") && r.request.body.system.includes("about 465 words"));

  r = await scenario(`${PLAYER}?run=wait&job=selection#job-1`);
  check("an episode made from a selection says so", r.source.endsWith("· the part you selected"), r.source);

  r = await scenario(`${PLAYER}?run=wait&key=long#job-1`);
  check("an episode cut off at the length limit says so", / It reached the length limit, so it ends early\.$/.test(r.cost), r.cost);

  r = await scenario(`${PLAYER}?run=voices&voices=hi1#job-1`);
  check("one Hindi voice: both hosts use it, at two pitches, and the player says so", r.firstTwo[0].voice === "Google हिन्दी" && r.firstTwo[1].voice === "Google हिन्दी" && r.firstTwo[0].pitch !== r.firstTwo[1].pitch && /both hosts share it/.test(r.voiceNote) && r.voicesOpen, json(r.firstTwo));
  r = await scenario(`${PLAYER}?run=voices&voices=en#job-1`);
  check("no Hindi voice: English voices read it, with how to add a Hindi one", r.firstTwo[0].voice === "Microsoft Heera - English (India)" && /No Hindi voice is installed/.test(r.voiceNote) && /Add voices › Hindi/.test(r.voiceNote) && r.voicesOpen, json([r.firstTwo, r.voiceNote]));
  r = await scenario(`${PLAYER}?run=voices&voices=hi2#job-1`);
  check("two Hindi voices: no note, the picker stays closed, every voice listed", r.voiceNote === "" && r.voicesOpen === false && r.voiceOptions === 5, json([r.voiceNote, r.voiceOptions]));
  r = await scenario(`${PLAYER}?run=voices&voices=none#job-1`);
  check("no voices at all: says so; the browser's default voice gets a Hindi tag", /no speech voices/.test(r.voiceNote) && r.firstTwo[0].voice === null && r.firstTwo[0].lang === "hi-IN" && r.errors.length === 0, json([r.voiceNote, r.firstTwo]));

  r = await scenario(`${PLAYER}?run=html&key=html#job-1`);
  check("HTML written by the model is shown as text, never run", r.texts[0].includes('<img src=x onerror="window.__pwned=1">') && r.imgs === 0 && r.scripts === 0 && r.pwned === false && r.title === "<b>Bold</b> title", json(r.texts));

  r = await scenario(`${PLAYER}?run=lost&key=slow#job-1`);
  check("the connection drops mid-episode: says so, with Try again", /connection to the extension dropped/.test(r.problem) && r.retryShown && r.errors.length === 0, json(r));

  const errorCases = [
    ["no key", "key=none", (x) => /Add your Anthropic API key in settings/.test(x.problem) && x.settingsShown && x.retryShown && x.optionsOpened === 1 && x.apiCalls === 0],
    ["wrong key", "key=bad", (x) => /didn't accept the saved API key/.test(x.problem) && x.settingsShown && x.optionsOpened === 1],
    ["rate limited", "key=rate", (x) => /rate-limiting/.test(x.problem) && !x.settingsShown && x.retryShown],
    ["overloaded", "key=busy", (x) => /servers are busy/.test(x.problem) && x.retryShown],
    ["refused", "key=refuse", (x) => /declined/.test(x.problem) && x.lines === 0],
    ["not a script", "key=junk", (x) => /didn't come back as a script/.test(x.problem) && x.lines === 0],
    ["an article no longer remembered", "job=none", (x) => /lost its article/.test(x.problem) && !x.retryShown && x.apiCalls === 0],
    ["a page without an article", "job=short", (x) => /Found only 42 words/.test(x.problem) && !x.retryShown && x.apiCalls === 0 && x.source.includes("Sign in")],
    ["a page Chrome won't let extensions read", "job=restricted", (x) => /doesn't let extensions read this kind of page/.test(x.problem) && !x.retryShown]
  ];
  for (const [name, query, ok] of errorCases) {
    r = await scenario(`${PLAYER}?run=error&${query}#job-1`);
    check(`error shown: ${name}`, ok(r) && r.playText === "▶ Play" && r.errors.length === 0, json(r));
  }

  section("Pages: settings");
  r = await scenario("/__options?key=none", 8000);
  check("settings: three models with prices", r.models && r.models.length === 3 && r.models[0].includes("Claude Opus 5.5") && r.models[0].includes("$4 in / $20 out") && r.models[2].includes("$0.10 in / $0.50 out"), json(r.models));
  check("settings: the languages and lengths", json(r.languages) === json(["Hinglish", "English"]) && json(r.lengths) === json(["Short (about 3 min)", "Medium (about 6 min)", "Long (about 10 min)"]), json([r.languages, r.lengths]));
  check("settings: defaults are picked", r.defaults === "claude-opus-5-5,hinglish,medium", r.defaults);
  check("settings: no key yet", r.noKeyStatus === "No key yet. Episodes need one." && r.forgetHidden);
  check("settings: an empty key isn't saved", r.empty.stored === null && r.empty.status === "Paste a key first.");
  check("settings: a wrong key is checked and not saved", r.bad.stored === null && r.bad.kind === "bad" && /didn't accept/.test(r.bad.status), json(r.bad));
  check("settings: a good key is checked and saved", r.good.stored === "sk-ant-test-ok" && r.good.kind === "ok" && r.forgetShown, json(r.good));
  check("settings: model, language and length are saved", json(r.savedSettings) === json({ model: "claude-haiku-5-5", language: "english", length: "long" }), json(r.savedSettings));
  check("settings: Show reveals the key and says so", r.shownType === "text" && r.showPressed === "true" && r.hiddenType === "password");
  check("settings: Remove key deletes it", r.afterForget.stored === null && r.afterForget.field === "" && /removed/.test(r.afterForget.status));
  check("settings: each check is a free model lookup", json(r.checks) === json(["sk-ant-test-bad", "sk-ant-test-ok"]), json(r.checks));
  check("settings: no script errors", r.errors.length === 0, json(r.errors));

  if (shots) {
    mkdirSync(shots, { recursive: true });
    const shot = async (path, file, budget, size) => {
      mock.reset();
      await runChrome([`--screenshot=${join(shots, file)}`, "--force-device-scale-factor=2"], `${mock.url}${path}`, budget, size);
    };
    await shot(`${PLAYER}?shot=playing#job-1`, "player.png", 15000, "1100,1000");
    await shot(`${PLAYER}?shot=voices&voices=en#job-1`, "voices.png", 15000, "1100,720");
    await shot("/__options?key=none&shot=1", "settings.png", 3000, "720,1300");
    console.log(`screenshots saved to ${shots}`);
  }
  rmSync(work, { recursive: true, force: true });
  void lines;
}
