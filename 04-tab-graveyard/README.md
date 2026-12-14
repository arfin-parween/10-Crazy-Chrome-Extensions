# 🪦 Tab Graveyard

**Day 4 of [10 Crazy Chrome Extensions](../README.md)**

Tabs you haven't looked at for 3 days get buried in a graveyard, each with its own tombstone and epitaph. Revive them with one click, or let them rest in peace.

![The graveyard](docs/graveyard.png)

| The popup | An empty graveyard |
|---|---|
| ![Popup](docs/popup.png) | ![Empty graveyard](docs/empty.png) |

## How it works

1. **It remembers when you last looked at each tab.** Switching to a tab resets its clock.
2. **Once a minute it checks for forgotten tabs.** A tab you haven't looked at for **3 days** (you can change it) is saved as a grave, then closed.
3. **Some tabs are always safe:** pinned tabs, tabs playing sound, the tab you're on, `chrome://` pages, and any site you spare.
4. **Every grave gets an epitaph** that fits the page:
   - YouTube video: *"Watch later. Later never came."*
   - Stack Overflow: *"Copied the answer. Never closed the question."*
   - GitHub: *"Starred in spirit. Never cloned."*
   - A shopping cart: *"Added to cart. Removed from memory."*
   - A long read: *"12 min read. 0 min read."*
5. **🧟 Revive** reopens the page in a background tab. **Forget** removes the grave for good.
6. The graveyard is grouped into **Today**, **Yesterday**, **This week** and **Earlier**, and you can search it.

The badge on the icon shows how many graves there are.

## Install (2 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `04-tab-graveyard` folder.

Chrome will say it can **"Read your browsing history"**. That's how the `tabs` permission is worded: the extension needs each tab's address and title to make its grave. Nothing leaves your computer.

**Try it in 2 minutes:**
1. In the extension's **Details**, turn on **Allow access to file URLs**. The demo tabs are local files, and this lets Revive reopen them.
2. Open `demo/index.html`.
3. In the popup, set **Bury tabs I haven't seen for** to **1 min (demo)**.
4. Open the six demo tabs from the page, then stay on the demo page.
5. After a minute or two they're gone. Click **Open the graveyard**.

## The popup

- How many tabs are open, and the **next 3 to go**, with time left
- **Open the graveyard** (focuses it if it's already open)
- **Bury forgotten tabs now**, without waiting for the next check
- Bury after: 1 day, 3 days, 1 week or 2 weeks (plus 1 minute for the demo)
- **Auto-bury** on or off
- **Never bury this site** for the site you're on
- Today's burials and revivals

## Under the hood

```
tabs.onActivated / onCreated ──►  background.js  ◄── chrome.alarms, every minute
                                     │  graveyard-state.js: who's forgotten?
                                     ├── save graves ──► chrome.storage.local
                                     └── then close those tabs
graveyard.html / popup ── "revive", "forget" ──► background.js
```

- **[`graveyard-state.js`](graveyard-state.js)** holds all the rules as pure functions: who can be buried, idle time, epitaphs, graves, search and grouping. No Chrome APIs, so it's unit-tested in Node.
- **[`background.js`](background.js)** is the only writer of the state. Updates go through a promise queue, so a tab switch, a sweep and a Revive click can't overwrite each other.
- **No content scripts at all.** Everything happens in the service worker and the extension's own pages.
- Favicons come from Chrome's own cache through the `favicon` permission, so the graveyard never loads anything from the buried sites.
- The graveyard keeps the newest 500 graves. Burying the same page twice keeps one grave.

## Run the tests

```bash
node test/run.mjs          # 138 checks: unit, background and pages in headless Chrome
node test/run.mjs --unit   # unit + background only, no Chrome needed
```

- **Rules:** who can be buried, the 3-day boundary to the millisecond, the next-to-go order, restart seeding, every epitaph rule, graves, search, grouping and time formatting.
- **Background:** the real `background.js` runs in Node with a fake `chrome` and a fake clock:
  - install, 2 days (nothing), 3 days (buried), and only the right tabs
  - graves are saved before tabs close
  - revive, forget, badge and stats
  - switching to a tab resets its clock; spared sites and "off" are respected
  - a burst of tab switches during a sweep loses nothing
  - a browser restart, the same page buried twice, and a page that can't reopen
- **Pages:** the graveyard page and popup run in headless Chrome, talking to the real `background.js` through the same fake `chrome`. That covers revive, forget, forget all, search, the empty state, a failed revive, every popup control, and a page title full of HTML.

## What I learned

- **Chrome's `lastAccessed` is when you switched *to* a tab, not when you left it.** A tab you sat on all afternoon still looks old. So the extension keeps its own times and marks the open tabs as seen on every check.
- **Tab ids don't survive a browser restart.** After a restart, old ids can point at different tabs. The saved times are cleared on startup and rebuilt from Chrome's `lastAccessed`.
- **Save first, close second.** If closing happened first and saving failed, the tab would be gone with no grave.
- **Installing shouldn't close a week of tabs.** On install, every tab's clock starts at zero.
- **Page titles are written by websites.** Titles only ever go into the page with `textContent`, and a test checks that a title full of HTML shows up as plain text.
- **A fake that's too fast hides bugs.** My first fake `chrome.storage` answered instantly, so taking out the update queue didn't fail any test. Real storage answers on a later tick. Once the fake did the same, removing the queue failed 3 tests.

## Privacy

Everything stays in your browser. No network requests and no analytics. The graveyard is stored in `chrome.storage.local` on your computer.
