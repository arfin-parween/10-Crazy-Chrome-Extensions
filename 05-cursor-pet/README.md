# 🐾 Cursor Pet

**Day 5 of [10 Crazy Chrome Extensions](../README.md)**

A tiny pet lives in the corner of every page. Move your mouse and it walks over and sits next to it. Stop for 30 seconds and it curls up for a nap. Click it and you get hearts.

![Cursor Pet demo](docs/demo.gif)

![Billi walking to the mouse](docs/walk.png)

| Petted | Napping | The popup |
|---|---|---|
| ![Moti with hearts](docs/happy.png) | ![Bhoot asleep](docs/sleep.png) | ![Popup](docs/popup.png) |

## The pets

- **Billi** 🐱 an orange cat with a swishing tail
- **Moti** 🐶 a floppy-eared pup who wags when you pet him
- **Bhoot** 👻 a small ghost who floats instead of walking

They're all drawn in SVG, so they stay sharp at any size.

## How it works

1. **It follows your mouse.** It walks toward the pointer and sits down when it's close, facing the way it walked. A small wiggle of the mouse doesn't get it up again.
2. **It naps.** Leave the mouse and keyboard alone for 30 seconds (you can pick 15 s, 30 s, 1 min or 2 min). Its eyes close, it squashes down and zzz float up. Move the mouse and it wakes with a stretch before it follows again.
3. **It likes being petted.** Click it for a hop, a happy face and three hearts. The click stays with the pet, so it never clicks a link underneath.
4. **It stays out of the way.** Only the pet itself takes clicks, never the empty space around it. It hides in fullscreen video, stays fully on screen, and sits still when the mouse leaves the window. If your system asks for reduced motion, it still follows you but skips the bouncing.

## Install (2 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `05-cursor-pet` folder.

Chrome will say it can **"Read and change all your data on all websites"**. That's how Chrome words any extension that draws on every page. The pet needs it to appear on your tabs. It reads only your mouse position, and nothing leaves your computer.

Tabs that were already open get the pet right away. Chrome's own pages (`chrome://`) and the Web Store never do.

**Try it in 1 minute:**
1. In the extension's **Details**, turn on **Allow access to file URLs** (the demo page is a local file).
2. Open `demo/index.html`.
3. Move your mouse around the park, click your pet, then leave it alone for 30 seconds.

## The popup

- Pick **Billi**, **Moti** or **Bhoot**
- Today's walk: *"🐾 Billi walked 13.0 m today"*, plus naps and pets
- **Size:** small, medium or large
- **Speed:** chill, normal or zoomies
- **Naps after** 15 s, 30 s, 1 min or 2 min idle
- **Show my pet** on or off everywhere
- **Hide on** the site you're on

Settings sync across your Chrome profile, and every open tab changes as soon as you pick something.

## Under the hood

```
mousemove, keys, scroll ──►  content.js  (one per tab, inside a shadow root)
                               │  every frame: pet-state.js step()
                               │  sit → walk → sit … sleep → wake … happy
                               └── every 10 s: distance, naps, pets ──► background.js
                                                                          │ one queue
                                                                          ▼
popup ◄──────────────────── chrome.storage (settings: sync, today's stats: local)
```

- **[`pet-state.js`](pet-state.js)** has all the rules as pure functions: one `step()` takes the pet, the mouse, the time and the settings and returns the pet's next state. No DOM and no Chrome APIs, so it's unit-tested in Node.
- **[`pets.js`](pets.js)** draws the three pets. Every pet has the same named parts (legs, tail, open and shut eyes, two mouths), so one set of CSS animations works for all of them.
- **[`content.js`](content.js)** puts the pet in a shadow root, so page styles can't reach it and its styles can't leak out. Elements are built with `createElement`, never `innerHTML`, so it also works on strict pages like YouTube that enforce Trusted Types.
- **[`background.js`](background.js)** adds up the stats from every tab through a promise queue, so two tabs reporting at once can't overwrite each other.
- Walking distance is real screen distance: CSS has 96 pixels to the inch, so 3,780 px is one metre.

## Run the tests

```bash
node test/run.mjs                # 99 checks: unit, background, and pages in headless Chrome
node test/run.mjs --unit         # unit + background only, no Chrome needed
node test/run.mjs --shots docs   # also retake the screenshots
```

- **Rules:** speed, stopping distance, the wiggle gap, facing, the frame-time cap, staying on screen, the nap boundary to the millisecond, waking, petting, settings, stats and distance formatting. Every pet drawing is checked for its parts.
- **Background:** the real `background.js` in Node with a fake `chrome`: install puts the pet into open web and file tabs only, and three tabs reporting at the same moment lose nothing.
- **Pages:** the real content script on the demo page in headless Chrome, driven by fake mouse events. It covers following at about 240 px/s, arriving, turning around, napping and waking, petting (and the click not reaching the page), every setting, hiding on a site, corners, and the mouse leaving the window. One page is as strict as YouTube (Trusted Types and a strict CSP). The real popup runs too, and every control is checked.

## What I learned

- **Headless Chrome barely runs animation frames.** With `--virtual-time-budget` it ran 1 frame in 2 seconds, so the pet never moved in my first test run. Timers still run, so the tests swap `requestAnimationFrame` for a 60 fps timer. The extension itself still uses real animation frames.
- **Floating point can make a pet walk on the spot.** Walking diagonally, it could end up 0.00000000000003 px short of where it should stop, and then walk in place forever. It now counts as arrived within half a pixel, and a test walks three diagonals.
- **A long frame shouldn't be a teleport.** When you come back to a tab after a minute, the first frame says a minute has passed. The pet moves at most 0.1 s worth per frame.
- **The mouse leaving the window looks like an ordinary `mouseout`.** The only difference is that `relatedTarget` is `null`. That's how the pet knows to sit down instead of chasing a pointer that isn't there.
- **CSS animations don't run in virtual time either.** For the screenshots, each animation is paused at a moment where you can see it, like hearts in mid-air.

## Privacy

Everything stays in your browser. No network requests and no analytics. The extension only sees where your mouse is, and it keeps nothing but today's three numbers: distance, naps and pets.
