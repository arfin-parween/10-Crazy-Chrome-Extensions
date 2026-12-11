# ⛓ Doomscroll Jail

**Day 2 of [10 Crazy Chrome Extensions](../README.md)**

Scroll Reels or Shorts for too long and the page locks behind bars. The only way out is to answer a coding or stats question correctly. The more often you get locked up, the longer your sentence.

![The jail](docs/jail.png)

| Last minute warning | Wrong answer |
|---|---|
| ![Countdown pill](docs/warning.png) | ![Wrong answer](docs/jail-wrong.png) |

## How it works

1. You get a **daily scroll budget** (10 minutes by default) shared across Instagram, YouTube Shorts, TikTok and Facebook Reels.
2. Time only counts while the tab is **visible and focused**. A Short playing in a background tab doesn't count.
3. In the last minute, a countdown shows up in the corner.
4. When the budget runs out, the bars slam down. The video pauses and mutes, and scrolling and arrow keys stop working.
5. **Pay bail** by answering correctly. That gives you a fresh budget.
6. **Sentences get longer.** The 1st lock costs 1 question, the 2nd costs 2, and the 3rd and later cost 3.
7. A **wrong answer** shows the right answer and why, then makes you wait 15 seconds for a new question.
8. Or click **Close this tab and touch grass 🌱**.

Everything resets at midnight. Normal YouTube videos, the Facebook feed and every other site are left alone.

## The questions

- **54 hand-written questions:** JavaScript and Python gotchas, SQL, Big-O, Git, HTTP, probability, Bayes, distributions and hypothesis tests.
- **11 generators** that make fresh number questions every time: mean, median, range, percent change, z-scores, expected value, binary, loop counts, `range()` sums and more. You can't memorize your way out.
- 40% of questions are generated, and the last 20 hand-written ones you saw are skipped.
- Pick **Coding**, **Stats** or both in the popup.

Want to add your own? Add one to `DJ_BANK` in [`questions.js`](questions.js) and run the tests:

```js
{ id: "c31", topic: "coding", label: "Python", q: "What does this print?", code: "print(2 ** 10)",
  options: ["20", "1024", "100", "12"], answer: 1, explain: "** is power: 2¹⁰ = 1024." },
```

## Install (2 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `02-doomscroll-jail` folder.

**Try it in 1 minute:** open the extension's **Details** and turn on **Allow access to file URLs**. Then open `demo/index.html`, a fake endless feed. In the popup, set the budget to **1 min (demo)**, then scroll until jail.

## The popup

- Today's usage, with a progress bar, or how many questions are left if you're locked up
- Daily budget: 5, 10, 15, 20 or 30 minutes (plus 1 minute for the demo)
- Which sites to jail
- Which question topics to use
- Today's bails paid and wrong answers

## Under the hood

```
content.js (on each jail site)          background.js (single writer)
  every 1 s: visible + focused? ──tick──►  jail-state.js: addTime / answer
  locked? → bars, pause, block scroll ◄── chrome.storage.local (all tabs listen)
```

- [`jail-state.js`](jail-state.js) holds all the rules as pure functions (`addTime`, `answer`, `normalize` for the daily reset). No Chrome APIs, so it's unit-tested in Node.
- [`background.js`](background.js) is the only place state gets written. Updates go through a promise queue, so ticks from three open tabs can't overwrite each other.
- [`content.js`](content.js) draws the jail in a **shadow DOM**, so the site's CSS can't break it. It re-adds the jail if you delete it in DevTools, and it re-pauses autoplaying videos every second.
- [`config.js`](config.js) lists the sites. YouTube only counts on `/shorts`, and it's checked every second because YouTube changes pages without reloading.

## Run the tests

```bash
node test/run.mjs          # 292 checks: unit + end to end in headless Chrome
node test/run.mjs --unit   # just the unit tests, no Chrome needed
```

- **Rules:** budgets, locking, longer sentences, the daily reset, and caps on bogus ticks.
- **Every bank question:** valid answer index, 4 distinct options, an explanation.
- **2,000 runs of each generator.** Each answer is recomputed from the question text by separate code.
- **End to end with the real content script:**
  - counting time, locking, paying bail, sentence #2, wrong answers and the cooldown
  - blocked scrolling and arrow keys
  - the overlay coming back after you delete it in DevTools
  - a **strict page like YouTube**, with Trusted Types and a CSP that blocks inline styles

## What I learned

- **YouTube breaks `innerHTML`, even in extensions.** Its Trusted Types policy makes `innerHTML` throw, so the overlay is built with `createElement`. The test suite has a strict CSP page that catches this. Putting `innerHTML` back fails 4 checks.
- **Constructed stylesheets get past strict `style-src`.** An inline `<style>` tag can be blocked by a page's CSP. `new CSSStyleSheet()` plus `adoptedStyleSheets` isn't.
- **Pick one writer for shared state.** With three Shorts tabs open, each content script writing its own time would lose updates. Sending ticks to the service worker and queuing them fixes it.
- **Count focus, not presence.** `visibilityState === "visible"` plus `document.hasFocus()` means a background tab or another window doesn't drain your budget.
- **Test generated questions with separate code.** Recomputing each answer from the question's own text catches cases where the generator and its question disagree.

## Honest note

It's a speed bump, not a prison. You can turn it off in `chrome://extensions`. But having to *go turn off the extension* is usually enough to make you notice what you're doing.

## Privacy

Everything stays in your browser (`chrome.storage`). No network requests, no analytics. It only has access to instagram.com, youtube.com, tiktok.com and facebook.com.
