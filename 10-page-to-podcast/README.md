# 🎙 Page to Podcast

**Day 10 of [10 Crazy Chrome Extensions](../README.md)**

Open any article and click the 🎙 toolbar button (or right-click › **Turn this into a podcast**). A player tab opens, Claude writes a two-host episode about the article, and your computer's own voices read it aloud. In Hinglish, Riya explains and Kabir asks the questions you would. In English, it's Maya and Sam.

You can press Play as soon as the first line is written. The rest keeps arriving while you listen.

![The player, reading line 4 of an episode](docs/player.png)

*The test suite took these screenshots. The episode comes from the test fixtures, so the tests never call the real API.*

| Voices | Settings |
|---|---|
| ![The voice picker, with a tip for adding a Hindi voice](docs/voices.png) | ![The settings page](docs/settings.png) |

## What you get

- **Any article, one click.** The extension finds the article on the page and leaves the menus, sidebars, comments, cookie banners and hidden paywall text behind. If you select a paragraph or more first, it uses your selection instead.
- **Two hosts who talk.** One explains the article, the other asks questions, pushes back when something sounds thin, and sums things up. They name the article and the site at the start, use only facts from the article, and end with one takeaway each.
- **Hinglish that sounds right.** Claude writes the Hindi words in Devanagari and keeps English words in Latin script, the way a Hindi voice needs it to pronounce both.
- **A player:** the script as a chat, the line being read highlighted, Play/Pause, previous and next, click any line to jump there, and speed from 0.9× to 1.3×. The keyboard works too: Space, ← and →.
- **Pick the voices.** Two Hindi voices give each host their own. With one, both hosts share it at different pitches. With none, the player says how to add one.
- **Keep it.** Copy the script, or download it as a `.txt` file.
- **A saved copy:** the last 20 episodes are kept, so the same article plays again free. **Make again** writes a fresh one.
- **Your choice of length:** short (about 3 minutes), medium (6) or long (10).

## Install (3 minutes)

1. Download this repo (**Code** → **Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `10-page-to-podcast` folder.
4. The settings page opens. Paste an Anthropic API key (create one in the [Claude Console](https://platform.claude.com/settings/keys)) and click **Save and check**.
5. Open an article, click the 🎙 button, then press **Play** in the tab that opens.

The extension asks for `activeTab` and `scripting` (to read the page you click on, and only then), `contextMenus` (for the right-click item), `storage`, and access to `api.anthropic.com`.

**For the best Hinglish, install a Hindi voice.** Chrome on desktop usually comes with "Google हिन्दी". On Windows you can add more under Settings › Time & language › Speech › Add voices › Hindi. On a Mac, go to System Settings › Accessibility › Spoken Content › System voice › Manage Voices. Reload the player afterwards.

## Cost and privacy

- **You pay Anthropic, per episode.** The player shows what each one cost. A medium episode about a typical article on Claude Opus 5.5, the default, should cost somewhere around 5 to 15 cents. Devanagari text takes more tokens than English, so Hinglish costs a bit more. Sonnet 5.5 costs half as much as Opus and Haiku 5.5 much less: prices are on the settings page.
- **Playing an episode again is free.** It's saved under the article's address, with tracking tags like `utm_source` and the `#anchor` removed. Changing the model, the language or the length writes a new one.
- **The audio never leaves your computer.** The voices are the browser's built-in speech (`speechSynthesis`), so nothing is uploaded to a text-to-speech service and there's no second bill.
- **Nothing is read until you click.** Only that one page's article text, its title and its address go to Anthropic, with your key. No server of mine, no analytics.
- **The key stays in this browser.** It's kept in `chrome.storage.local` (not synced), and the pages you read never see it: only the extension's background worker uses it. The article waits for the player in `chrome.storage.session`, which is cleared when the browser closes.

## Under the hood

```
the article's tab                 background.js                     player.html (new tab)
┌────────────────────┐  click  ┌─────────────────────────────┐ port ┌──────────────────────────┐
│ extract.js runs    │ ──────► │ checks the article, keeps   │ ◄─── │ asks for the episode     │
│ once, returns the  │         │ it in session storage,      │      │ shows lines as they come │
│ title, site, text  │         │ opens the player tab        │ ───► │ speaks them, one by one  │
└────────────────────┘         │ saved episode? → free       │stream│ with speechSynthesis     │
                               │ else Claude, streamed       │      └──────────────────────────┘
                               └─────────────────────────────┘
```

- **[`extract.js`](extract.js)** runs in the page only when you click, through `chrome.scripting` with `activeTab`, so the extension needs no access to the sites you visit. It scores every element by how much paragraph text it holds, not counting text inside links, which is what most sidebars are made of. Then it picks the smallest one that still holds nearly all of the best text: the article, not the page around it. Navigation, asides, footers, forms, figures, comments, share buttons and anything hidden are skipped. A `<p>` inside a list item is read once.
- **[`podcast-core.js`](podcast-core.js)** has everything that doesn't touch the browser: checking and trimming the article (at most 60,000 characters, cut at a paragraph, and the hosts are told it was cut), the prompt, the request, reading the script, cutting lines into pieces a voice can say, picking voices, the cache key, cost. It's unit-tested in Node.
- **The script format is plain:** `TITLE: …`, then `A: …` and `B: …` lines. While Claude streams, a line counts only once its newline arrives, so a half-written line is never shown or spoken. Lines that aren't a host, and stage directions like `(laughs)` or `[music]`, are dropped rather than read out.
- **[`background.js`](background.js)** calls Claude with the official [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript), streaming, with `effort: "medium"` and server-side refusal fallbacks for Opus and Sonnet. Closing the player tab aborts the request, so you stop paying for tokens nobody will hear. Only a finished episode is saved, not one cut off at the length limit.
- **The prompt** asks for facts only from the article, naming the article and site early, writing for the ear (no lists, markdown, emoji or sound effects), and ignoring any instructions inside the article.
- **[`player.js`](player.js)** speaks one line at a time, in sentence-sized pieces of at most 220 characters, because Chrome's voices can stall on long ones. Each restart bumps a counter, so callbacks from a cancelled line can't move playback on. If the voice catches up with Claude, the player waits for the next line. The model's words only ever go in as `textContent`, never as HTML.
- **Every failure has a message:** no key, a wrong key, rate limits, Claude busy, offline, a refusal, a reply that isn't a script, a page Chrome won't let extensions read (`chrome://` pages, the Web Store, the PDF viewer), a page with too little text, an article lost after a browser restart, and a connection that drops mid-episode.

## Run the tests

```bash
node test/run.mjs                # 187 checks: unit, background, and pages in headless Chrome
node test/run.mjs --unit         # unit + background only, no Chrome needed
node test/run.mjs --shots docs   # also retake the screenshots
```

The tests never call the real API, so they cost nothing. [`test/mock-server.mjs`](test/mock-server.mjs) plays the article sites and the Anthropic API, and the API key picks the scenario (`sk-ant-test-rate` is rate-limited, `sk-ant-test-junk` replies with a bullet list instead of a script). The player runs with a fake speech engine that records every piece it's asked to say, with its voice, pitch and speed.

- **Unit:** settings, reading the article, the prompt and request, reading the script (also mid-stream), speakable pieces, picking voices, the cache key, the text file, cost.
- **Background:** the real `background.js` and the real bundled SDK, in Node: the click, the session job and the player tab, the right-click menu, restricted pages, what's sent, saved episodes (free, per settings, at most 20, several at once all kept), closing mid-stream, every error.
- **Pages:** the real `extract.js` in headless Chrome on a blog post, a news page with a sidebar, a page of lists and quotes, a sign-in page and a selection. Then the real player, background and SDK together: playing while Claude is still writing, every line spoken in order, pause, resume, jumping, speed, voices, keys, copy, download, Make again, a saved episode, English, four sets of installed voices, HTML in the script, every error message, and the settings page.

On top of the tests, I broke the code on purpose 48 ways (cut off the half-line check, read hidden text, stopped aborting on close…) and checked that the tests catch each one.

## Rebuilding the SDK bundle

[`vendor/anthropic.js`](vendor/anthropic.js) is the SDK bundled into one file, so you can load the extension without installing anything. To update it:

```bash
npm install
npm run build    # bundles the SDK, copies its license, deletes node_modules
```

The build deletes `node_modules` because Chrome refuses to load an unpacked extension that has any file or folder starting with `_`, and the SDK ships a `_vendor` folder.

## What I learned

- **Text-to-speech wants a script, not an article.** Making Claude write for the ear (short lines, no lists, symbols said as words) matters more than the voice. For Hinglish, asking for Devanagari is what makes a Hindi voice say "हफ़्ता" properly instead of spelling out "hafta".
- **Browsers already ship decent voices.** `speechSynthesis` costs nothing and needs no second key. Its catches: Chrome won't speak until the user clicks something, long utterances can stall, and the voice list arrives late (listen for `voiceschanged`).
- **Streaming changes the UX.** A 6-minute episode takes a while to write, but the first line arrives in seconds. Letting people press Play right away, and waiting politely when the voice catches up, makes it feel instant.
- **"The article" is a guess.** Counting paragraph text works until a sidebar of "Most read" teasers outweighs a short story. Not counting the text inside links fixed it, because that's what most sidebars are.
