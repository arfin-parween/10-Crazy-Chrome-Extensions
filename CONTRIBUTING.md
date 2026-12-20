# Contributing

Thanks for wanting to help! 🙌 This repo is made for first-time contributors: plain JavaScript, no frameworks, no build step. Most first issues are a small change to one data file.

## Find something to work on

1. Look at the [`good first issue`](https://github.com/arfin-parween/10-Crazy-Chrome-Extensions/issues?q=is%3Aopen+label%3A%22good+first+issue%22) list.
2. Comment on the issue to claim it, and **wait until it's assigned to you** before opening a PR, so two people don't do the same work. Skip issues that already have an assignee.
3. Have your own idea? Open an issue first and describe it.

## Make your change

1. **Fork** this repo (the **Fork** button, top right), then clone your fork:
   ```bash
   git clone https://github.com/<your-username>/10-Crazy-Chrome-Extensions.git
   cd 10-Crazy-Chrome-Extensions
   ```
2. Create a branch:
   ```bash
   git checkout -b add-desi-phrases
   ```
3. Make your change. Each extension is one folder, for example `01-desi-mode/`.
4. **Run that extension's test** with [Node.js](https://nodejs.org/) 18 or newer:
   ```bash
   node 02-doomscroll-jail/test/run.mjs
   ```
   Desi Mode's test runs in headless Chrome. If it says `Chrome not found`, set the path first, e.g. `CHROME="/path/to/chrome" node 01-desi-mode/test/run.mjs`.
5. **Try it in Chrome:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the extension's folder. After a change, click the ↻ reload icon on the extension's card.

## Open a pull request

1. Commit and push to your fork:
   ```bash
   git add .
   git commit -m "Desi Mode: add 10 shopping phrases"
   git push -u origin add-desi-phrases
   ```
2. On GitHub, click **Compare & pull request**. In the description, write which issue it fixes (`Fixes #1`) and paste the test output.
3. I review every PR. If I leave a **suggested change**, click **Commit suggestion** to apply it. No need to edit the file again yourself.

## Style

- Keep it plain JavaScript (no new libraries or build tools).
- Keep the humour friendly: funny, never mean about any group of people.
- One change per pull request is easiest to review.

First PR ever? That's great. Ask anything in the issue, and I'll help you through it. 💖
