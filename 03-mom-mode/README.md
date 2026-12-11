# 👩 Mom Mode

**Day 3 of [10 Crazy Chrome Extensions](../README.md)**

Browse too long and Mummy shows up. She dims your screen, says it out loud in Hindi (*"Beta, so jao ab"*), and gets angrier every time you snooze.

| Level 1 | Level 2 | Level 3 |
|---|---|---|
| ![Level 1](docs/level-1.png) | ![Level 2](docs/level-2.png) | ![Level 3](docs/level-3.png) |
| *"Beta, 64 minute se screen pe ho. Thoda break le lo?"* | *"Maine kya kaha tha? Break lo!"* | *"Bas! Ab main WiFi band kar rahi hoon!"* 🩴 |

| After bedtime | Taking a break |
|---|---|
| ![Night](docs/night.png) | ![Break](docs/break.png) |

## How it works

1. **She keeps count.** One hour of browsing without a break (you can change it) and she slides up from the bottom of the page.
2. **Bedtime.** After 23:30 (you can change it) she shows up whatever the time count, with night lines: *"Beta, so jao ab. 12:48 baj gaye hain."*
3. **She speaks.** Every line is said out loud with a Hindi voice when your computer has one.
4. **Snooze = she comes back angrier.** Each snooze lasts 5 minutes, and she gets angrier every time:
   - 🙂 **Level 1** is gentle and dims the page a little.
   - 😠 **Level 2** is stern. Sharma ji's son gets mentioned.
   - 😡 **Level 3** makes the screen nearly black. She waves a **chappal**, and the *"5 min aur"* button **runs away from your mouse**. After 4 escapes it gives up: *"Theek hai… LAST time 😩"*.
5. **A break makes her happy.** Every tab dims for a 5-minute break with a countdown: *"Shabaash beta! Paani piyo."* At night, *"Okay Mummy, good night"* dims every tab until 6 AM.
6. **"Kaam urgent hai 😬"** ends a break early, but it counts as a snooze, so she comes back at level 2.
7. **Real breaks count.** Step away from the computer for 5 minutes and she calms down and resets the count. Time spent in other apps (VS Code, Zoom) doesn't count at all.

## Install (2 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `03-mom-mode` folder.

**Meet her right away:** open any normal website, click the extension, then click **📞 Call Mummy now**. To see her get angry, snooze a few times with the reminder set to **1 min (demo)**.

There's also a demo page at `demo/index.html`. To use it, turn on **Allow access to file URLs** in the extension's Details.

## The popup

- **Status:** minutes without a break, or snoozed (and when she's back), or on a break.
- **📞 Call Mummy now** brings her up immediately. Great for showing friends.
- **Settings:**
  - break reminder after 30 minutes to 2 hours (plus 1 minute for the demo)
  - bedtime on or off, and its time
  - break length: 5, 10 or 15 minutes
  - her voice on or off, with a 🔊 Test button
- **Today:** her visits, your snoozes, your breaks.

## Under the hood

```
background.js  ── every minute (chrome.alarms) ──►  idle? Chrome focused?
     │                                               mom-state.js: tick / snooze / startBreak
     ├── chrome.tts.speak(line in Hindi)
     └── chrome.storage.local "mom" ──► content.js in every tab draws Mummy
```

- **[`mom-state.js`](mom-state.js)** holds all the rules as pure functions: `tick`, `snooze`, `startBreak`, `endBreakEarly`, `isNight`, `view`. They're unit-tested in Node with fake clocks.
- **[`lines.js`](lines.js)** has every line twice:
  - `text` in Roman Hinglish for the screen
  - `hi` in Devanagari for the voice, because a Hindi voice reading Roman "Beta" sounds like an English word
- **[`background.js`](background.js)** is the only writer of the state:
  - `chrome.idle` tells it when you've stepped away
  - `chrome.windows.getLastFocused` checks that Chrome itself has focus
  - `chrome.tts` does the voice (see below for why not the page's own speech)
- **[`content.js`](content.js)**:
  - draws Mummy as an inline SVG (original art, 4 faces plus a chappal) in a shadow DOM
  - fades in the dim layer, blocks scrolling while she talks, and pauses videos
  - puts her back if a page removes her
- **On install** it injects itself into tabs that are already open, so "Call Mummy now" works without reloading anything.

## Run the tests

```bash
node test/run.mjs          # 173 checks: unit + end to end in headless Chrome
node test/run.mjs --unit   # just the unit tests, no Chrome needed
```

- **Rules:** the 60-minute trigger, snooze → level 2 → level 3 (capped), breaks, "Kaam urgent hai", idle resets, the daily stats reset.
- **Bedtime maths:** 23:29 vs 23:30, past midnight, 6 AM, a bedtime after midnight, the night break ending at 6:00 the next day.
- **Every line:**
  - the Hindi version really is in Devanagari
  - the screen version is in Roman script
  - both versions use the same placeholders
  - she never repeats a line twice in a row
- **Voice picking:** female Hindi first, then any Hindi voice, then Indian English, then nothing.
- **End to end:**
  - dim levels and faces at each level
  - the running-away button: dodges 4 times, then lets you click
  - the snooze reply, the break countdown, night buttons, scroll blocking
  - re-appearing after being deleted
  - a strict Trusted Types + CSP page

## What I learned

- **Use `chrome.tts`, not `speechSynthesis`.** Web pages can't talk until you've clicked something. `chrome.tts` in the service worker can, and it can use Chrome's online Hindi voice.
- **Hindi voices need Devanagari.** Give a Hindi voice "Beta, so jao ab" and it struggles. Give it "बेटा, सो जाओ अब" and it sounds like a real mom. So every line is stored twice.
- **Content scripts skip tabs that are already open.** After installing, nothing happens in existing tabs until they're reloaded. `chrome.scripting.executeScript` in `onInstalled` fixes that.
- **To slide something in, paint it off-screen first.** If you add the element and the "showing" class in the same frame, there's no animation. Mount it, read `offsetWidth`, then add the class.
- **Don't test the middle of an animation.** In headless Chrome, the computed opacity read 0 halfway through the fade even though the screenshot was dark. The test now turns off the transition and checks the target value.

## Privacy

Everything stays in your browser. No network requests and no analytics. The voice uses whatever voices your browser has; Chrome's own Hindi voice may be generated online by Google.
