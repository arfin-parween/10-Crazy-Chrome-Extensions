# 🗺 Explain This Repo

**Day 9 of [10 Crazy Chrome Extensions](../README.md)**

Open any repo on GitHub and click **🗺 Explain this repo**. Claude reads the file tree, the README, the build files and the main source files, and writes you a walkthrough: what the project is, how the parts connect, a small map, one request traced through the code, which files to read first, and how to run it. Every file it names is a link, and a path that doesn't exist in the repo gets a ⚠ instead.

Then ask it anything: "Where is auth handled?" Follow-up questions reuse the repo Claude already read, so they cost a fraction of the first walkthrough.

![A walkthrough of a demo repo](docs/walkthrough.png)

*The test suite took these screenshots on a demo repo. The walkthrough comes from the test fixtures, so the tests never call the real API.*

| A follow-up question | The button | Settings |
|---|---|---|
| ![A follow-up answer](docs/ask.png) | ![The button on a repo page](docs/button.png) | ![The settings page](docs/settings.png) |

## What you get

- **A 🗺 Explain this repo button** on a repo's home page and in its folders.
- **The walkthrough, in seven parts:** 🗺 In one breath, 🏗 The architecture, 🧭 Map (a small text diagram), 🔄 How it works, 🚪 Where to start (a reading list in order), 🧪 Run it, and ⚠️ Watch out for.
- **Paths you can click.** Every file or folder in backticks is checked against the repo's real file tree. A real path becomes a link to it on GitHub. A path that isn't there is marked ⚠ "not found in this repo". A bare name like `index.html` links only if exactly one file has that name. The panel counts both: "🔗 13 paths link to real files · ⚠ 1 path isn't in this repo".
- **What Claude read:** the list of files it was given, and which ones were cut short.
- **Follow-up questions** in a box under the walkthrough. Each answer knows the walkthrough and the last four questions, and its paths are links too.
- **A saved copy:** a walkthrough is kept in the browser, so opening the same repo again shows it at once, free. **Explain again** writes a fresh one.
- **For you:** pick "I write code" or "I'm new to code" (jargon explained the first time it appears), and English or Hinglish.

## Install (3 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `09-explain-this-repo` folder.
4. The settings page opens. Paste an Anthropic API key (create one in the [Claude Console](https://platform.claude.com/settings/keys)) and click **Save and check**.
5. Open any public repo on GitHub and click **🗺 Explain this repo**.

The extension asks for access to `github.com` (for the button), `api.github.com` and `raw.githubusercontent.com` (to read the repo) and `api.anthropic.com` (to send it to Claude).

## Cost and privacy

- **You pay Anthropic, per walkthrough.** A walkthrough reads up to about 30,000 tokens of the repo, and the panel shows what it cost. On Claude Opus 5.5, the default, a mid-sized repo is around 15 to 25 cents. Sonnet 5.5 costs half as much and Haiku 5.5 much less: prices are on the settings page.
- **Follow-ups are cheap.** The repo is sent first and marked for Anthropic's prompt cache, so a question asked within five minutes reads it back at 5% of the normal price. The panel shows how many tokens came from the cache.
- **Opening a repo again is free.** The last 30 walkthroughs are saved in the browser. Changing the model, the language or who it's for writes a new one.
- **Public repos only.** The repo is read through GitHub's public API, which can't see private repos. Without signing in, GitHub allows 60 lookups an hour from one address, and each walkthrough uses two. Downloading files doesn't count.
- **Nothing is sent until you click.** The repo's files go to Anthropic with your key and nowhere else. No server of mine, no analytics.
- **The key stays in this browser.** It's kept in `chrome.storage.local` (not synced), and GitHub's pages never see it: only the extension's background worker reads it.

## Under the hood

```
github.com repo page                            background.js (service worker)
┌───────────────────────────────┐   port    ┌─────────────────────────────────────────┐
│ content.js (shadow root)      │           │ saved walkthrough? → free               │
│   🗺 button, side panel,      │ ────────► │ api.github.com: repo + file tree (2)    │
│   links checked paths,        │           │ raw.githubusercontent.com: key files    │
│   follow-up questions         │ ◄──────── │ Claude, streamed, repo block cached     │
└───────────────────────────────┘  stream   └─────────────────────────────────────────┘
```

- **[`repo-core.js`](repo-core.js)** has everything that doesn't touch the browser: which pages get the button, picking files, folding the tree, the prompt, the request, checking paths, cost. It's unit-tested in Node.
- **Picking what to read.** The README comes first (up to 30,000 characters), then build files (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`…), architecture and contributing docs, entry points (`main`, `index`, `app`, `server`, `cli`…), then the rest of the source near the top. Never `node_modules`, `vendor`, `dist`, lockfiles, images, minified code, tests, examples or playgrounds. In a monorepo every package gets a turn before one fills the list. A file that's too long is cut, and the cut is written into the text so Claude knows. The budget is 120,000 characters across at most 24 files.
- **Folding the tree.** A small repo's tree is sent whole. A big one shows its shallow files and folds deeper folders into one line each with a file count, like `packages/pkg7/src/ (80 files)`, so even Vite's 3,000 files fit in about 160 lines.
- **[`background.js`](background.js)** asks Claude with the official [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript), streaming, with `effort: "medium"` and server-side refusal fallbacks for Opus and Sonnet. The repo material is the first block of the message, with `cache_control`. The walkthrough and every follow-up start with exactly the same bytes, so the cache is hit. The material is built the same way every time, so even after Chrome stops the worker, a rebuilt copy still hits it.
- **The prompt** says to use only what the files show and never guess, to name real paths in backticks and never invent one, to take commands only from the README or build files, and to ignore any instructions inside the repo.
- **[`content.js`](content.js)** draws the button and the panel in a shadow root. The model's words only ever go in as `textContent`, never as HTML. GitHub changes pages without reloading, so the button follows the address.
- **Every failure has a message:** no key, a wrong key, rate limits on either side (GitHub's with the time it resets), Claude busy, offline, a refusal, a private or empty repo, a walkthrough cut off at the length limit. A walkthrough that was cut off or refused isn't saved.

## Run the tests

```bash
node test/run.mjs                # 201 checks: unit, background, and pages in headless Chrome
node test/run.mjs --unit         # unit + background only, no Chrome needed
node test/run.mjs --shots docs   # also retake the screenshots
```

The tests never call GitHub or the real API, so they cost nothing. [`test/mock-server.mjs`](test/mock-server.mjs) plays GitHub's pages, its API, raw files and the Anthropic API, including a pretend prompt cache that remembers the prefixes it has seen. The demo repos in [`test/fixtures/repos.mjs`](test/fixtures/repos.mjs) include a small Express shop (with `node_modules`, a lockfile, a minified bundle, a binary logo, two files called `app.js`, and a comment telling AI reviewers to ignore their instructions), a README too long to send whole, a branch with a slash in its name, a repo of 4,800 files that GitHub only half sends, a file that fails to download, an empty repo, a private one, and one past GitHub's hourly limit.

- **Unit:** pages, settings, picking files, folding the tree, the prompt and request, the cache prefix, paths and links, cost.
- **Background:** the real `background.js` and the real bundled SDK, in Node: what's downloaded and sent, the saved walkthroughs (free, per settings, at most 30, two at once both kept), follow-ups hitting the cache, a restarted worker, closing mid-stream, every error.
- **Pages:** the real content script, background and SDK together in headless Chrome: the status steps, streaming, links and ⚠ marks, the reading list, the saved copy, Explain again, follow-up questions, HTML in the answer, GitHub's page changes, every error message, a page that enforces Trusted Types, and the settings page.

I also ran the real background against real GitHub (with Claude mocked) on `expressjs/cors`, `psf/requests` and `vitejs/vite`. That's how the playground, template and monorepo rules got in.

## Rebuilding the SDK bundle

[`vendor/anthropic.js`](vendor/anthropic.js) is the SDK bundled into one file, so you can load the extension without installing anything. To update it:

```bash
npm install
npm run build    # bundles the SDK, copies its license, deletes node_modules
```

The build deletes `node_modules` because Chrome refuses to load an unpacked extension that has any file or folder starting with `_`, and the SDK ships a `_vendor` folder.

## What I learned

- **Choosing files is the real work.** My first rules read Vite's `playground/` demos instead of Vite, because a demo app's `main.js` looks exactly like an entry point. Then capping each folder fixed Vite and broke Requests, whose whole library sits in one folder. Two passes solved both: spread across packages first, then spend what's left on the next best files.
- **Models invent plausible paths.** Asking for real paths works most of the time, but "most of the time" means a link to a file that doesn't exist. Checking each backticked path against the tree costs nothing, and a ⚠ is more honest than a 404.
- **The prompt cache wants identical bytes.** Follow-ups only got cheap once the repo material was the first block, the question came after the cache marker, and the system prompt held both the walkthrough rules and the follow-up rules, so it never changes between the two.
- **GitHub's API counts lookups, not downloads.** Two API calls give the default branch and the whole file tree, and raw file downloads don't count against the 60-an-hour limit, so a walkthrough needs just two of them.
