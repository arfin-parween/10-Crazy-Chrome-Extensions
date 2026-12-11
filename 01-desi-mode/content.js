// Desi Mode content script: swaps English UI words for Hinglish on every page.
(() => {
  const DEFAULTS = { enabled: true, spice: "mild", pausedSites: [] };

  // Never touch code, editors or anything the user is typing into.
  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT",
    "CODE", "PRE", "KBD", "SAMP", "VAR", "TEMPLATE", "IFRAME"
  ]);

  // Text inside these counts as UI, so single words get swapped there.
  const UI_SELECTOR = [
    "button", "a", "label", "nav", "summary", "option", "th", "legend",
    "[role=button]", "[role=tab]", "[role=menuitem]", "[role=link]",
    "[role=alert]", "[role=status]", "[role=dialog] h1", "[role=dialog] h2"
  ].join(",");

  // Short loose text ("Loading...", "Error") also counts as UI.
  const SHORT_TEXT_WORDS = 3;

  const FORM_FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
  const ATTRS = ["placeholder", "title"];
  const BUTTON_INPUT_TYPES = new Set(["submit", "button", "reset"]);

  // Build one regex for phrases and one for single words, longest first,
  // so "try again" wins over "try" and "are you sure?" over "are you sure".
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const byLengthDesc = (a, b) => b.length - a.length;
  const keys = Object.keys(DESI_DICTIONARY);
  const makeRegex = (list) =>
    new RegExp(
      "(?<![\\p{L}\\p{N}])(" + list.sort(byLengthDesc).map(escape).join("|") + ")(?![\\p{L}\\p{N}])",
      "giu"
    );
  const PHRASE_RE = makeRegex(keys.filter((k) => k.includes(" ")));
  const WORD_RE = makeRegex(keys.filter((k) => !k.includes(" ")));

  let settings = { ...DEFAULTS };
  let active = false;

  // node -> { original, swapped } so we can undo, and so we can tell our own
  // edits apart from the page changing its text later.
  const textEdits = new Map();
  // element -> { attrName: { original, swapped } }
  const attrEdits = new Map();

  function matchCase(original, replacement) {
    const letters = original.replace(/[^\p{L}]/gu, "");
    // "SUBMIT" → "BHEJ DO", but leave "OK" → "Theek hai" alone
    if (letters.length > 2 && letters === letters.toUpperCase()) {
      return replacement.toUpperCase();
    }
    if (original[0] === original[0].toLowerCase() && original[0] !== original[0].toUpperCase()) {
      return replacement[0].toLowerCase() + replacement.slice(1);
    }
    return replacement;
  }

  function translate(text, isUi) {
    const swap = (m) => matchCase(m, DESI_DICTIONARY[m.toLowerCase()]);
    let out = text.replace(PHRASE_RE, swap);
    if (isUi || settings.spice === "full") {
      out = out.replace(WORD_RE, swap);
    }
    return out;
  }

  function isSkipped(el) {
    for (let e = el; e; e = e.parentElement) {
      if (SKIP_TAGS.has(e.tagName)) return true;
      if (e.isContentEditable) return true;
    }
    return false;
  }

  function isUiText(el, text) {
    if (el.closest(UI_SELECTOR)) return true;
    const words = text.trim().split(/\s+/).filter(Boolean);
    return words.length > 0 && words.length <= SHORT_TEXT_WORDS;
  }

  function swapTextNode(node) {
    const value = node.nodeValue;
    if (!value || !value.trim()) return;
    const prev = textEdits.get(node);
    if (prev && prev.swapped === value) return; // already ours
    const parent = node.parentElement;
    if (!parent || isSkipped(parent)) return;
    const out = translate(value, isUiText(parent, value));
    if (out !== value) {
      textEdits.set(node, { original: value, swapped: out });
      node.nodeValue = out;
    } else if (prev) {
      textEdits.delete(node); // page replaced our text with something untranslatable
    }
  }

  function swapAttr(el, name) {
    const value = el.getAttribute(name);
    if (!value) return;
    const edits = attrEdits.get(el) || {};
    if (edits[name] && edits[name].swapped === value) return;
    const out = translate(value, true);
    if (out !== value) {
      edits[name] = { original: value, swapped: out };
      attrEdits.set(el, edits);
      el.setAttribute(name, out);
    }
  }

  function swapElementAttrs(el) {
    for (const name of ATTRS) if (el.hasAttribute(name)) swapAttr(el, name);
    if (el.tagName === "INPUT" && BUTTON_INPUT_TYPES.has((el.type || "").toLowerCase())) {
      swapAttr(el, "value");
    }
  }

  // ---------- aria-label ----------
  // A screen reader or voice-control user needs the accessible name to match
  // what's on screen ("label in name", WCAG 2.5.3). So an aria-label that
  // repeats the visible text follows it into Hinglish. An aria-label with no
  // visible text (icon buttons) is the only description some users get, so
  // it stays in English.
  const ARIA = "aria-label";
  const norm = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const isButtonInput = (el) =>
    el.tagName === "INPUT" && BUTTON_INPUT_TYPES.has((el.type || "").toLowerCase());

  // The element's visible text now, and as it was before we touched it.
  function visibleText(el) {
    if (isButtonInput(el)) {
      const v = el.getAttribute("value") || "";
      const e = (attrEdits.get(el) || {}).value;
      return { current: v, original: e && e.swapped === v ? e.original : v };
    }
    let current = "";
    let original = "";
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const e = textEdits.get(n);
      current += n.nodeValue;
      original += e && e.swapped === n.nodeValue ? e.original : n.nodeValue;
    }
    return { current, original };
  }

  function syncAria(el) {
    const label = el.getAttribute(ARIA);
    if (!label) return;
    if (el.tagName === "INPUT" ? !isButtonInput(el) : isSkipped(el)) return;
    const edits = attrEdits.get(el) || {};
    const prev = edits[ARIA];
    const ours = prev && prev.swapped === label;
    const originalLabel = ours ? prev.original : label;
    const { current, original } = visibleText(el);
    let want = originalLabel;
    if (norm(original) && norm(originalLabel) === norm(original) && norm(current) !== norm(original)) {
      want = current.replace(/\s+/g, " ").trim();
    }
    if (want === label) return;
    if (want === originalLabel) {
      delete edits[ARIA]; // back to the page's own label
    } else {
      edits[ARIA] = { original: originalLabel, swapped: want };
      attrEdits.set(el, edits);
    }
    el.setAttribute(ARIA, want);
  }

  // Run after a subtree is swapped: its own labels, and the nearest labelled
  // ancestor, whose visible text may have just changed.
  function syncAriaAround(root) {
    const base = root.nodeType === Node.ELEMENT_NODE ? root : root.parentElement;
    if (base) {
      const anc = base.closest("[aria-label]");
      if (anc) syncAria(anc);
    }
    if (root.querySelectorAll) root.querySelectorAll("[aria-label]").forEach(syncAria);
  }

  function swapTree(root) {
    swapSubtree(root);
    syncAriaAround(root);
  }

  function swapSubtree(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      swapTextNode(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE) {
      if (FORM_FIELDS.has(root.tagName)) {
        swapElementAttrs(root);
        return;
      }
      if (isSkipped(root)) return;
      swapElementAttrs(root);
    }
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      {
        acceptNode(n) {
          if (n.nodeType === Node.ELEMENT_NODE && SKIP_TAGS.has(n.tagName)) {
            // Form fields keep what the user typed, but their placeholder
            // and button label are fair game.
            if (FORM_FIELDS.has(n.tagName)) swapElementAttrs(n);
            return NodeFilter.FILTER_REJECT; // skip whole subtree
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) swapTextNode(n);
      else swapElementAttrs(n);
    }
  }

  function restoreAll() {
    for (const [node, { original, swapped }] of textEdits) {
      if (node.nodeValue === swapped) node.nodeValue = original;
    }
    textEdits.clear();
    for (const [el, edits] of attrEdits) {
      for (const [name, { original, swapped }] of Object.entries(edits)) {
        if (el.getAttribute(name) === swapped) el.setAttribute(name, original);
      }
    }
    attrEdits.clear();
  }

  function pruneDetached() {
    for (const node of textEdits.keys()) if (!node.isConnected) textEdits.delete(node);
    for (const el of attrEdits.keys()) if (!el.isConnected) attrEdits.delete(el);
  }

  // aria-labels only mirror visible text that's already counted.
  function swapCount() {
    let n = textEdits.size;
    for (const edits of attrEdits.values()) n += Object.keys(edits).filter((k) => k !== ARIA).length;
    return n;
  }

  let lastReported = -1;
  function reportCount() {
    pruneDetached();
    const n = active ? swapCount() : 0;
    if (n === lastReported) return;
    lastReported = n;
    try {
      chrome.runtime.sendMessage({ type: "desi-count", count: n });
    } catch (_) {
      // extension was reloaded; this old content script is orphaned
    }
  }

  // Pages keep changing (React, infinite scroll, toasts). Batch the changes
  // and swap only what was added or edited.
  const pending = new Set();
  let scheduled = false;
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "childList") r.addedNodes.forEach((n) => pending.add(n));
      else if (r.type === "characterData") pending.add(r.target);
      else if (r.type === "attributes") pending.add(r.target);
    }
    if (!scheduled && pending.size) {
      scheduled = true;
      setTimeout(flush, 150);
    }
  });

  function flush() {
    scheduled = false;
    if (!active) {
      pending.clear();
      return;
    }
    const nodes = [...pending];
    pending.clear();
    for (const n of nodes) if (n.isConnected) swapTree(n);
    observer.takeRecords(); // drop the records our own edits just caused
    reportCount();
  }

  function observe() {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS, "value", ARIA]
    });
  }

  function shouldRun() {
    return settings.enabled && !settings.pausedSites.includes(location.hostname);
  }

  function apply() {
    observer.disconnect();
    restoreAll();
    active = shouldRun();
    if (active) {
      swapTree(document.body || document.documentElement);
      observe();
    }
    reportCount();
  }

  chrome.storage.sync.get(DEFAULTS, (stored) => {
    settings = { ...DEFAULTS, ...stored };
    apply();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      settings[key] = newValue === undefined ? DEFAULTS[key] : newValue;
    }
    apply();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "desi-get-count") {
      pruneDetached();
      sendResponse({ count: active ? swapCount() : 0, host: location.hostname });
    }
  });
})();
