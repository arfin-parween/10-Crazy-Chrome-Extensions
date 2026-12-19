# 🧩 10 Crazy Chrome Extensions

Ten small, slightly unhinged Chrome extensions, built one at a time. Each one is a single folder you can load into Chrome in 2 minutes. No build step, no frameworks.

The first five are pure JavaScript. The last five use an LLM API.

| # | Extension | What it does | Status |
|---|---|---|---|
| 1 | [🌶 Desi Mode](01-desi-mode) | Swaps boring website words with Hinglish. *Submit* → *Bhej do*, *Error* → *Arre yaar* · [📝 Medium post](https://medium.com/@arfinparween/i-built-a-chrome-extension-that-turns-every-website-hinglish-6bce687cd5b5) | ✅ Done |
| 2 | [⛓ Doomscroll Jail](02-doomscroll-jail) | After 10 minutes of Shorts or Reels, the page locks until you solve a coding or stats question | ✅ Done |
| 3 | [👩 Mom Mode](03-mom-mode) | Browse too long and a mom voice says *"Beta, so jao ab"* while the screen dims | ✅ Done |
| 4 | [🪦 Tab Graveyard](04-tab-graveyard) | Tabs untouched for days get buried in a graveyard with tombstones. Revive or forget them | ✅ Done |
| 5 | [🐈 Cursor Pet](05-cursor-pet) | A tiny pet follows your cursor on every site, naps when you're idle, and gives you hearts when you click it | ✅ Done |
| 6 | [🔥 Roast My Code](06-roast-my-code) | An AI button on any GitHub file or PR gives a savage but useful code review | ✅ Done |
| 7 | [🎓 YouTube Exam Mode](07-youtube-exam-mode) | Pauses tutorials every few minutes and quizzes you on what was just explained | ✅ Done |
| 8 | [📈 LinkedIn Cringe Meter](08-linkedin-cringe-meter) | Scores LinkedIn posts for cringe (*"I'm humbled to announce…"*) on a meter | ✅ Done |
| 9 | [🗺 Explain This Repo](09-explain-this-repo) | One click on any GitHub repo gives an AI walkthrough of the architecture and where to start | ✅ Done |
| 10 | [🎙 Page to Podcast](10-page-to-podcast) | Turns any article into a two-person Hinglish podcast with an LLM and text-to-speech | ✅ Done |

## Install any extension

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or clone it:
   ```bash
   git clone https://github.com/arfin-parween/10-Crazy-Chrome-Extensions.git
   ```
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the extension's folder (for example `01-desi-mode`).

It also works in Edge, Brave and other Chromium browsers.

## Each folder has

- The extension (Manifest V3, plain JS)
- A README with screenshots, install steps, how it works and **what I learned**
- A demo page and a test you can run with `node`

## Contributing

New to open source? This repo is a great place to start. Pick a [`good first issue`](https://github.com/arfin-parween/10-Crazy-Chrome-Extensions/issues?q=is%3Aopen+label%3A%22good+first+issue%22) and follow [CONTRIBUTING.md](CONTRIBUTING.md). I review every PR myself.

## Follow along

All ten are out. ⭐ Star the repo if one of them made your browser a little more fun.

## License

[MIT](LICENSE)
