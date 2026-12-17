# 📈 LinkedIn Cringe Meter

**Day 8 of [10 Crazy Chrome Extensions](../README.md)**

Every post in your LinkedIn feed gets a 📈 button. Click it and Claude scores the post from 0 to 100 for cringe, names the tropes it found, quotes the exact words that gave each one away, and says what the post actually means in plain words. "I'm humbled and honored to announce…" comes out as "I got a new job."

![The meter on a humblebrag post](docs/meter.png)

*The test suite took these screenshots on a demo feed. The scores come from the test fixtures, so the tests never call the real API.*

| Scored feed | Right-click on any text | Settings |
|---|---|---|
| ![Pills on a scored feed](docs/feed.png) | ![The right-click card](docs/selection.png) | ![The settings page](docs/settings.png) |

## What you get

- **A 📈 Cringe check pill** above the text of every post. Click it and it turns into the score: `📈 42/100 · 😬 Classic LinkedIn`, colored from green to red.
- **The meter:** the score on a bar, a one-line verdict, and the tropes it found (humblebrag, broetry, the stranger parable, engagement bait, the hashtag pile and more), each with the quote from the post that proves it.
- **"In plain words":** the post in one sentence, deadpan.
- **Five levels:** 🧊 Refreshingly normal, 🙂 Mild LinkedIn energy, 😬 Classic LinkedIn, 🤢 Broetry alert, 💀 Peak cringe. Agree?
- **Hard news isn't mocked.** A post about a layoff, an illness, a death, or someone asking for help gets "🤝 Not rating this one" and a kind line instead of a score.
- **Right-click works anywhere on LinkedIn.** Select some text, right-click, pick **📈 Check the cringe**, and a card shows the meter. Use it on comments, articles, or a post the pill missed.

In settings you can pick the model, get the verdicts in Hinglish, and turn on **Score posts by themselves as I scroll**: every post that stays on screen for a second and a half is scored, two at a time, and shows just the pill until you click it.

## Install (3 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `08-linkedin-cringe-meter` folder.
4. The settings page opens. Paste an Anthropic API key (create one in the [Claude Console](https://platform.claude.com/settings/keys)) and click **Save and check**.
5. Open your LinkedIn feed and click **📈 Cringe check** on a post.

The extension asks for access to `www.linkedin.com` (to add the pills and read the post you click) and to `api.anthropic.com` (to send it to Claude). It can't see any other site.

## Cost and privacy

- **You pay Anthropic, per post.** Each score is one request on your key, and the meter shows the model and what it cost. A typical post costs less than a cent on Claude Opus 5.5, the default. Sonnet 5.5 costs half as much and Haiku 5.5 much less: prices are on the settings page.
- **A post is only paid for once.** The last 200 scores are kept in the browser, so opening the same post again, even after a reload, shows "already scored, free". Changing the model or language scores it fresh.
- **Only the post's text goes out.** Not the author's name, not your profile, not the comments, not the rest of the feed. Nothing goes through a server of mine, and there are no analytics.
- **Nothing is sent until you click,** unless you turn on scoring as you scroll.
- **The key stays in this browser.** It's kept in `chrome.storage.local` (not synced), and LinkedIn's page never sees it: only the extension's background worker reads it.

## Under the hood

```
linkedin.com feed                               background.js (service worker)
┌──────────────────────────────────┐  message  ┌──────────────────────────────────────┐
│ content.js (shadow roots)        │           │ cache hit? → free                    │
│   finds posts, reads their text, │ ────────► │ client.beta.messages.stream(…)       │
│   📈 pill + meter, right-click   │           │   via vendor/anthropic.js (the SDK)  │
│   card                           │ ◄──────── │ JSON schema → quotes checked         │
└──────────────────────────────────┘   score   └──────────────────────────────────────┘
```

- **[`cringe-core.js`](cringe-core.js)** has everything that doesn't touch the browser: tidying the text, what's worth sending, the prompt, the request, the checks on Claude's answer, the levels and prices. It's unit-tested in Node.
- **[`background.js`](background.js)** asks Claude with the official [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript). The request uses structured outputs (`output_config.format` with a JSON schema), so the reply is always JSON in the right shape. Scoring one post is a small job, so it asks for `effort: "low"`, and it turns on server-side refusal fallbacks for Opus and Sonnet.
- **Every quote is checked against the post.** A trope whose quote isn't really in the post (ignoring case, spacing and curly quotes) is dropped, so the meter only ever highlights words the author actually wrote. The score is kept between 0 and 100, and a post marked sensitive loses its score and tropes even if the model sent some.
- **The prompt** gives the score bands and the list of tropes, and says to quote the post word for word, never to invent cringe, to judge the writing and not the person, to leave hard news alone, and to ignore any instructions inside the post.
- **[`content.js`](content.js)** finds posts by LinkedIn's class names and reads the text the way it's shown: line breaks kept (one-line paragraphs are half of broetry), the screen-reader copy and the "…see more" button left out. A reshare is judged on the resharer's own words, not the post inside it. The pills and meters live in shadow roots, and the model's words only ever go in as `textContent`, never as HTML. Clicks on the meter stop there, so they don't open the post.
- **The feed keeps changing,** so the extension watches it: new posts get a pill as you scroll, and when LinkedIn redraws a post, the meter goes back in its place with its score.
- **LinkedIn changes its markup** now and then, and I couldn't check these class names against a logged-in feed. If the pills stop showing up, the right-click menu still works on any text you select.
- **Every failure has a message:** no key, a wrong key, rate limits, Claude busy, offline, a refusal, a cut-off answer or broken JSON, with **Open settings** or **Try again** where it helps.

## Run the tests

```bash
node test/run.mjs                # 123 checks: unit, background, and pages in headless Chrome
node test/run.mjs --unit         # unit + background only, no Chrome needed
node test/run.mjs --shots docs   # also retake the screenshots
```

The tests never call the real API, so they cost nothing. [`test/mock-server.mjs`](test/mock-server.mjs) plays both a LinkedIn feed and the Anthropic API. The demo feed is built with LinkedIn's markup: screen-reader copies of names and text, "…see more" buttons, a reshare with a post inside it, comments, a photo post with no text. The mock scores posts with fixed rules, so every test knows the answer. The API key picks what the mock does: `sk-ant-test-refuse` refuses, `sk-ant-test-fakequote` adds a trope whose quote isn't in the post, `sk-ant-test-html` puts HTML in the verdict.

- **Unit:** tidying text, the length limits, settings, the prompt and request, the quote checks, the levels and prices.
- **Background:** the real `background.js` and the real bundled SDK, in Node, against the mock: the request body, the cache (same post free, another model paid, three posts at once all kept, oldest dropped after 200), the right-click menu, refusals, cut-off and broken replies, and that checking a key looks up a model for free instead of sending a paid message.
- **Pages:** the real content script, background and SDK together in headless Chrome: what's sent for each kind of post, the pill and the meter, folding it away, the sensitive post, a post too short to judge, scoring as you scroll, posts loaded later, a redrawn post, the right-click card, every error message, HTML in a verdict and in a post, a page that enforces Trusted Types, and the settings page.

## Rebuilding the SDK bundle

[`vendor/anthropic.js`](vendor/anthropic.js) is the SDK bundled into one file, so you can load the extension without installing anything. To update it:

```bash
npm install
npm run build    # bundles the SDK, copies its license, deletes node_modules
```

The build deletes `node_modules` because Chrome refuses to load an unpacked extension that has any file or folder starting with `_`, and the SDK ships a `_vendor` folder.

## What I learned

- **`textContent` throws away broetry.** A LinkedIn post's line breaks are `<br>` tags, so the plain text of a post is one long line, and "one thought per paragraph" disappears before Claude sees it. The extension walks the post itself and turns `<br>` and blocks back into line breaks.
- **LinkedIn says everything twice.** Names and post text come with a hidden copy for screen readers, so a naive read sends "Post text:" and the author's name along with the post. Skipping `.visually-hidden` fixed both the text and the privacy promise.
- **A model's quote needs checking.** Asking for exact quotes works most of the time, but "most of the time" means a highlighted line the author never wrote. Checking each quote against the post costs nothing and makes the meter trustworthy.
- **A cloned element keeps the host but not its shadow root.** When the page redraws a post by copying part of it, the copy holds an empty `.lcm-host` with nothing inside. The extension removes the dead copy before putting the real meter back.
- **Headless screenshots don't follow scrolling.** Scrolling a page before `--screenshot` gave a blank image, so the screenshot scenes hide posts instead of scrolling past them.
