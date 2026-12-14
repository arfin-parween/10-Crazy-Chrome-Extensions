// Tab Graveyard's rules as pure functions: no chrome.* calls, so they're
// unit-tested in Node. background.js is the only thing that writes state.

const TG_DEFAULTS = {
  enabled: true,
  buryAfterMinutes: 3 * 24 * 60, // 3 days without looking at a tab
  spared: [] // hosts that are never buried
};
const TG_MAX_STONES = 500; // the oldest graves are dug up after this
const TG_SCHEMES = /^(https?|file):/;
const DAY = 24 * 60 * 60 * 1000;

// Epitaphs. The first rule whose pattern matches "host/path title" wins.
const TG_EPITAPHS = [
  { match: /youtube\.com\/watch|youtu\.be|watch later|tutorial/, lines: [
    "Watch later. Later never came.",
    "Paused at 0:42. Forever."
  ] },
  { match: /stackoverflow\.com|stackexchange\.com/, lines: [
    "Copied the answer. Never closed the question.",
    "Marked as duplicate of every other open tab."
  ] },
  { match: /github\.com|readme|awesome-/, lines: [
    "Starred in spirit. Never cloned.",
    "Will read the README someday."
  ] },
  { match: /\bcart\b|checkout|wishlist|amazon\.|flipkart\./, lines: [
    "Added to cart. Removed from memory.",
    "Price was too high. Patience was too low."
  ] },
  { match: /min read|medium\.com|dev\.to|substack\.com|blog/, lines: [
    "12 min read. 0 min read.",
    "Saved for the weekend. Which weekend?"
  ] },
  { match: /docs\.|developer\.mozilla|documentation|api reference/, lines: [
    "Here lies the documentation you swore you'd read.",
    "RTFM. Never did."
  ] },
  { match: /wikipedia\.org|wiki/, lines: [
    "Fell into a rabbit hole. Never came out.",
    "Opened from a link inside a link inside a link."
  ] },
  { match: /google\.[a-z.]+\/search|bing\.com\/search|duckduckgo\.com/, lines: [
    "Searched once. Never found.",
    "The answer was on page 2."
  ] },
  { match: /linkedin\.com/, lines: ["Here lies a post you were going to comment on."] },
  { match: /twitter\.com|(^|\.)x\.com\//, lines: ["Opened to reply. Thought better of it."] },
  { match: /./, lines: [
    "Opened with the best intentions.",
    "Last words: \"I'll read this later.\"",
    "It was going to be useful someday.",
    "Loved, then left open.",
    "Here lies a tab. It meant well."
  ] }
];

const TabGraveyard = {
  settings(stored) {
    const s = { ...TG_DEFAULTS, ...(stored || {}) };
    s.spared = Array.isArray(s.spared) ? s.spared : [];
    return s;
  },

  today(now) {
    const d = new Date(now);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  },

  stats(stats, now) {
    const today = TabGraveyard.today(now);
    return stats && stats.date === today ? stats : { date: today, buried: 0, revived: 0 };
  },

  host(url) {
    try {
      const u = new URL(url);
      if (u.protocol === "file:") return "local file";
      return u.hostname.replace(/^www\./, "");
    } catch (_) {
      return "";
    }
  },

  // Can this tab ever be buried? Pinned, playing sound, open right now,
  // chrome:// pages and spared sites are safe.
  eligible(tab, settings) {
    if (!settings.enabled) return false;
    if (tab.active || tab.pinned || tab.audible || tab.incognito) return false;
    if (!TG_SCHEMES.test(tab.url || "")) return false;
    return !settings.spared.includes(TabGraveyard.host(tab.url));
  },

  // Update the "last looked at" times. Tabs open right now count as seen,
  // new tabs start counting now, closed tabs are forgotten.
  refreshSeen(tabs, lastSeen, now) {
    const next = {};
    for (const tab of tabs) {
      const prev = lastSeen && lastSeen[tab.id];
      next[tab.id] = tab.active ? now : typeof prev === "number" ? prev : now;
    }
    return next;
  },

  // After a browser restart every tab has a new id, so the old times are
  // useless. Chrome's own lastAccessed (when a tab was last switched to) is
  // the best guess; tabs without one start counting now.
  seedAfterRestart(tabs, now) {
    const seen = {};
    for (const tab of tabs) {
      const t = tab.lastAccessed;
      seen[tab.id] = tab.active || typeof t !== "number" || t > now ? now : t;
    }
    return seen;
  },

  idleMs(tab, lastSeen, now) {
    const seen = lastSeen[tab.id];
    return typeof seen === "number" ? Math.max(0, now - seen) : 0;
  },

  victims(tabs, lastSeen, now, settings) {
    const limit = settings.buryAfterMinutes * 60000;
    return tabs.filter((t) => TabGraveyard.eligible(t, settings) && TabGraveyard.idleMs(t, lastSeen, now) >= limit);
  },

  // The tabs that will be buried next, soonest first.
  nextToGo(tabs, lastSeen, now, settings, count = 3) {
    const limit = settings.buryAfterMinutes * 60000;
    return tabs
      .filter((t) => TabGraveyard.eligible(t, settings))
      .map((t) => ({ tab: t, leftMs: Math.max(0, limit - TabGraveyard.idleMs(t, lastSeen, now)) }))
      .sort((a, b) => a.leftMs - b.leftMs)
      .slice(0, count);
  },

  epitaph(tab, rnd = Math.random) {
    const text = `${TabGraveyard.host(tab.url)}${safePath(tab.url)} ${tab.title || ""}`.toLowerCase();
    const rule = TG_EPITAPHS.find((r) => r.match.test(text));
    return rule.lines[Math.floor(rnd() * rule.lines.length)];
  },

  stone(tab, lastSeen, now, rnd = Math.random) {
    return {
      id: `${now.toString(36)}-${tab.id}`,
      url: tab.url,
      title: (tab.title || "").trim() || tab.url,
      host: TabGraveyard.host(tab.url),
      lastSeen: typeof lastSeen[tab.id] === "number" ? lastSeen[tab.id] : now,
      buriedAt: now,
      epitaph: TabGraveyard.epitaph(tab, rnd)
    };
  },

  // Newest first. Burying the same page twice keeps only the newest grave.
  addStones(graveyard, stones, cap = TG_MAX_STONES) {
    const urls = new Set(stones.map((s) => s.url));
    return [...stones, ...(graveyard || []).filter((s) => !urls.has(s.url))].slice(0, cap);
  },

  removeStone(graveyard, id) {
    return (graveyard || []).filter((s) => s.id !== id);
  },

  search(graveyard, query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return graveyard;
    return graveyard.filter((s) => `${s.title} ${s.host} ${s.url}`.toLowerCase().includes(q));
  },

  // "Today", "Yesterday", "This week", "Earlier", by when it was buried.
  group(stone, now) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const t = start.getTime();
    if (stone.buriedAt >= t) return "Today";
    if (stone.buriedAt >= t - DAY) return "Yesterday";
    if (stone.buriedAt >= t - 6 * DAY) return "This week";
    return "Earlier";
  },

  ago(ms) {
    const min = Math.floor(ms / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
    const d = Math.floor(h / 24);
    return `${d} day${d === 1 ? "" : "s"} ago`;
  },

  // "2d 4h", "3h 10m", "45m", "now"
  left(ms) {
    const min = Math.ceil(ms / 60000);
    if (min <= 0) return "now";
    const d = Math.floor(min / 1440);
    const h = Math.floor((min % 1440) / 60);
    const m = min % 60;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    return `${m}m`;
  }
};

function safePath(url) {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch (_) {
    return "";
  }
}

if (typeof module !== "undefined") module.exports = { TabGraveyard, TG_DEFAULTS, TG_EPITAPHS, TG_MAX_STONES };
