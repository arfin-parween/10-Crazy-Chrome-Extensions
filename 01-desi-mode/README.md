# 🌶 Desi Mode

**Day 1 of [10 Crazy Chrome Extensions](../README.md)**

📝 **Read the build story on Medium:** [I built a Chrome extension that turns every website Hinglish](https://medium.com/@arfinparween/i-built-a-chrome-extension-that-turns-every-website-hinglish-6bce687cd5b5)

Turns boring website words into Hinglish. *Submit* becomes **Bhej do**, *Error* becomes **Arre yaar**, *Log out* becomes **Nikal lo**. It works on every website.

| Before | After |
|---|---|
| ![Before](docs/before.png) | ![After](docs/after.png) |

Turn on **Full masala** and it swaps the words in the body text too ([screenshot](docs/after-full.png)).

## Install (2 minutes)

1. Download this repo (green **Code** button → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` in Chrome (Edge and Brave work too).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `01-desi-mode` folder.
5. Open any website and watch it turn desi.

To try it on the bundled demo page (`demo/index.html`), open the extension's **Details** and turn on **Allow access to file URLs**.

## What it does

- **Swaps 100+ words and phrases**: *Something went wrong* → *Kuch toh gadbad hai*, *Add to cart* → *Jhole mein daalo*, *Settings* → *Jugaad*.
- **Spice levels**:
  - 🌶 **Mild** (default) swaps buttons, links, menus, labels, placeholders and short messages. Articles stay readable.
  - 🌶🌶🌶 **Full masala** swaps every matching word everywhere. Chaos.
- **Keeps up with live pages**: toasts, React apps and infinite scroll get swapped as they appear.
- **Doesn't break things**: it never touches code blocks, text boxes, or anything you're typing.
- **Screen-reader friendly**: an `aria-label` that repeats a button's text follows it into Hinglish, so what you hear matches what you see. An `aria-label` on an icon-only button stays in English, since it's the only description some users get.
- **Undo without a reload**: turn it off, or pause it for one site, and the original words come back.
- **Badge counter** on the icon shows how many words it swapped on the page.

## Add your own words

Open [`dictionary.js`](dictionary.js), add a line, then click ↻ on the extension in `chrome://extensions`:

```js
"invoice": "Bill bhai bill",
```

Phrases with spaces are swapped everywhere. Single words are swapped only in UI text (unless you use Full masala). PRs with funnier translations are welcome.

## How it works

```
page loads ──► content.js walks every text node ──► regex swap from dictionary.js
                     ▲                                        │
     MutationObserver (new text, toasts, React re-renders)    ▼
                     └───────────── badge count ◄── background.js
```

- [`content.js`](content.js) uses a `TreeWalker` to visit text nodes and skips `<code>`, `<pre>`, `<textarea>`, inputs and `contenteditable`.
- Two regexes, phrases first and then single words. Each is sorted longest first, so *Welcome back* beats *back*.
- A text node counts as UI if it sits inside a button, link, label, nav or `role=alert`, or if it's 3 words or fewer.
- Every swap is saved as `node → {original, swapped}`. That is how undo works, and how the script tells its own edits apart from the page's.
- Settings live in `chrome.storage.sync`, so they follow your Chrome profile.

## Run the tests

The test runs the real content script on the demo page in headless Chrome and checks the result (25 checks, including 9 for `aria-label`):

```bash
node test/run.mjs
node test/run.mjs --shots docs   # also re-render the screenshots
```

## What I learned

- **`\b` doesn't work for everything.** It fails after punctuation (`are you sure?`) and on non-English letters. Unicode lookarounds (`(?<![\p{L}\p{N}])`) fixed both.
- **A MutationObserver will trigger on its own edits.** Changing a text node fires another mutation. Calling `observer.takeRecords()` right after each batch drops those.
- **Swapping every word everywhere ruins pages.** "I like this" turning into "I Pasand aaya this" is funny once. Limiting single words to UI text made it something you can actually leave on.
- **Order matters.** If *back* is tried before *Welcome back*, you get "Swagat hai peeche". Sorting longest first fixes it.
- **Translating the screen but not the accessible name breaks voice control.** A button showing "Bhej do" with `aria-label="Submit"` won't respond to "click Bhej do" (WCAG 2.5.3, label in name). Now an `aria-label` that matched the visible text gets updated with it; one that doesn't match is left alone. A reader pointed this out in a comment on the Medium post.
- **Manifest V3 is simple for this.** One content script, one tiny service worker for the badge, and `storage` + `activeTab` permissions. No host permissions beyond the content script match.

## Privacy

It runs fully on your machine. No network requests, no analytics, nothing collected.
