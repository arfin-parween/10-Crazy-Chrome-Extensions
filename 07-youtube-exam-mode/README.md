# 🎓 YouTube Exam Mode

**Day 7 of [10 Crazy Chrome Extensions](../README.md)**

Turn it on for a tutorial and the video stops every few minutes for a short quiz on the part you just watched. Claude writes the questions from the video's transcript. Get one wrong and it tells you the right answer and the timestamp where it was explained. At the end you get a report card.

![A quiz over the paused video](docs/quiz.png)

*The test suite took these screenshots on a demo watch page. The questions come from the test fixtures, so the tests never call the real API.*

| The pill on the player | The report card | Settings |
|---|---|---|
| ![The Exam Mode pill](docs/pill.png) | ![The report card](docs/report.png) | ![The settings page](docs/settings.png) |

## What you get

- **A 🎓 Exam Mode pill** in the corner of the player. Click it and it reads the transcript, then shows when the next quiz is: "🎓 Quiz at 5:00".
- **A quiz at every checkpoint** (every 3, 5 or 10 minutes of video), with 2, 3 or 5 multiple-choice questions about that stretch only.
- **No waiting.** The questions are written 45 seconds before the checkpoint, so they're usually ready when the video pauses.
- **Feedback on every answer:** ✅ or ❌, a one-line explanation, and where in the video it was explained.
- **A score after each quiz,** with ⏪ links that jump back to what you missed.
- **A report card at the end:** a grade from A to F, your total, and every part worth rewatching.

Three modes in settings:

- **Relaxed:** a Skip quiz button.
- **Exam** (default): answer every question to keep watching.
- **Strict:** get two thirds right, or the video goes back to the start of that part and the same quiz waits for you at the end of it.

The questions can also come in Hinglish, and you can have Exam Mode switch itself on for every video.

It stays quiet where there's nothing to ask: a stretch with less than 40 words of speech (an intro over music, say) gets no quiz, and ads never trigger one. Jumping ahead with the seek bar doesn't count as watching, so skipped parts don't get quizzed either.

## Install (3 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `07-youtube-exam-mode` folder.
4. The settings page opens. Paste an Anthropic API key (create one in the [Claude Console](https://platform.claude.com/settings/keys)) and click **Save and check**.
5. Open a tutorial on YouTube and click **🎓 Exam Mode** on the player.

The extension asks for access to `www.youtube.com` (to add the pill and read the transcript) and to `api.anthropic.com` (to send it to Claude). It can't see any other site.

## Cost and privacy

- **You pay Anthropic, per quiz.** Every quiz is one request on your key, and the score screen shows the model and what that quiz cost. Claude Opus 5.5 is the default. Sonnet 5.5 costs half as much and Haiku 5.5 much less: prices are on the settings page.
- **Only the transcript goes out.** For each quiz, the lines from that stretch of video and the video's title go to Anthropic. Nothing else: no history, no account details, no server of mine in between, no analytics.
- **Nothing is sent until you turn it on,** and only for the video you turned it on for (unless you tick "Turn Exam Mode on for every video I open").
- **The key stays in this browser.** It's kept in `chrome.storage.local` (not synced), and YouTube's page never sees it: only the extension's background worker reads it.

## Under the hood

```
youtube.com watch page                          background.js (service worker)
┌──────────────────────────────────┐  message  ┌──────────────────────────────────────┐
│ transcript.js: opens "Show       │           │ client.beta.messages.stream(…)       │
│   transcript", reads, closes it  │ ────────► │   via vendor/anthropic.js (the SDK)  │
│ content.js (shadow root)         │           │ JSON schema → checked questions      │
│   🎓 pill, checkpoints, quiz     │ ◄──────── │                                      │
└──────────────────────────────────┘ questions └──────────────────────────────────────┘
```

- **[`exam-core.js`](exam-core.js)** has everything that doesn't touch the browser: which pages are videos, where the checkpoints go, the prompt, the request, the checks on Claude's questions, prices and grades. It's unit-tested in Node.
- **[`transcript.js`](transcript.js)** gets the transcript the way you would: it clicks **Show transcript** under the video, reads the lines out of the panel, then closes the panel again. If you already had it open, it leaves it open.
- **[`background.js`](background.js)** asks Claude with the official [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript). The request uses structured outputs (`output_config.format` with a JSON schema), so the reply is always JSON in the right shape. It asks for `effort: "medium"`, which is plenty for a few questions, and turns on server-side refusal fallbacks for Opus and Sonnet.
- **Claude's questions get checked anyway:** each one needs 2 to 6 different options, exactly one right answer that points at a real option, and a timestamp inside the part you watched. Anything else is dropped. The options are shuffled before you see them, so the right answer isn't always in the same place.
- **[`content.js`](content.js)** draws the pill and the quiz in a shadow root inside YouTube's player. The questions are written by a model, so they only ever go into the page as `textContent`, never as HTML. Clicks and keys inside the quiz stop there, so they can't play, pause or seek the video underneath, and pressing play during a quiz pauses it again.
- **The prompt** says to ask only about what this part explains, to test understanding rather than memory, that the transcript is auto-generated and may have mistakes, and to ignore any instructions inside it. It may return no questions at all when a stretch teaches nothing.
- **YouTube changes videos without reloading the page,** so the extension watches for that and resets: the new video starts with the pill off and its own transcript.
- **Every failure has a message:** no key, a wrong key, rate limits, Claude busy, offline, no transcript, a refusal, or questions that didn't pass the checks. The video waits on the message and **▶ Keep watching** carries on.

## Run the tests

```bash
node test/run.mjs                # 137 checks: unit, background, and pages in headless Chrome
node test/run.mjs --unit         # unit + background only, no Chrome needed
node test/run.mjs --shots docs   # also retake the screenshots
```

The tests never call the real API, so they cost nothing. [`test/mock-server.mjs`](test/mock-server.mjs) plays both a YouTube watch page and the Anthropic API. The demo page has a fake player the test moves forward a couple of seconds at a time, and a **Show transcript** button that opens a panel built like YouTube's. The API key picks what the mock does: `sk-ant-test-slow` takes its time, `sk-ant-test-refuse` refuses, `sk-ant-test-badq` returns a question whose answer doesn't exist.

- **Unit:** video URLs, timestamps, checkpoints and seeks, settings, the prompt and request, the question checks, prices and grades.
- **Background:** the real `background.js` and the real bundled SDK, in Node, against the mock: the request body, refusals, cut-off replies, broken JSON, bad questions, and that checking a key looks up a model for free instead of sending a paid message.
- **Pages:** the real content script, transcript reader, background and SDK together in headless Chrome. They play through whole videos: quizzes at the right times, the questions written ahead, all three modes, seeking, ads, the final quiz and report card, a video with no transcript, a description that loads late, changing videos without a reload, every error message, a question containing HTML, and the settings page.

## Rebuilding the SDK bundle

[`vendor/anthropic.js`](vendor/anthropic.js) is the SDK bundled into one file, so you can load the extension without installing anything. To update it:

```bash
npm install
npm run build    # bundles the SDK, copies its license, deletes node_modules
```

The build deletes `node_modules` because Chrome refuses to load an unpacked extension that has any file or folder starting with `_`, and the SDK ships a `_vendor` folder.

## What I learned

- **YouTube's caption files can't be fetched directly anymore.** The caption URLs in the page need a proof-of-origin token that YouTube's player generates, and without it they come back empty. The internal transcript endpoint answered with "Precondition check failed". Clicking **Show transcript** works because YouTube's own page does the loading, with whatever tokens it needs.
- **The transcript panel outlives the video.** When YouTube switches videos without reloading, the old video's transcript can still be in the page. The reader remembers what was there before it clicked and waits for different lines.
- **`all: initial` beats `[hidden]`.** The host element resets every inherited style so YouTube's CSS can't leak in, and that reset also undid `display: none` from the `hidden` attribute. It's shown and hidden with `style.display` instead.
- **Load settings before showing anything.** The pill first appeared before the settings had loaded, and when they arrived the state reset, so a click in that moment switched Exam Mode on and then silently off again. Now nothing shows until the settings are in.
