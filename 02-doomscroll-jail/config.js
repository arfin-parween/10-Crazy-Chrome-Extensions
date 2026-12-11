// Shared by the background worker, content script and popup.

const DJ_DEFAULTS = {
  limitMinutes: 10,
  sites: { instagram: true, youtubeShorts: true, tiktok: true, facebookReels: true },
  topics: { coding: true, stats: true }
};

// Which pages count as doomscrolling. Time on any of them adds up to one
// shared daily budget.
const DJ_SITES = [
  {
    id: "instagram",
    name: "Instagram",
    match: (u) => /(^|\.)instagram\.com$/.test(u.hostname)
  },
  {
    id: "youtubeShorts",
    name: "YouTube Shorts",
    match: (u) => /(^|\.)youtube\.com$/.test(u.hostname) && u.pathname.startsWith("/shorts")
  },
  {
    id: "tiktok",
    name: "TikTok",
    match: (u) => /(^|\.)tiktok\.com$/.test(u.hostname)
  },
  {
    id: "facebookReels",
    name: "Facebook Reels",
    match: (u) => /(^|\.)facebook\.com$/.test(u.hostname) && /^\/(reel|reels)\b/.test(u.pathname)
  },
  {
    // The bundled demo page, so you can try the extension without Instagram.
    id: "demo",
    name: "Demo page",
    hidden: true,
    match: (u) => u.protocol === "file:" && u.pathname.includes("/02-doomscroll-jail/demo/")
  }
];

function djSettings(stored) {
  const s = stored || {};
  return {
    limitMinutes: s.limitMinutes || DJ_DEFAULTS.limitMinutes,
    sites: { ...DJ_DEFAULTS.sites, ...(s.sites || {}) },
    topics: { ...DJ_DEFAULTS.topics, ...(s.topics || {}) }
  };
}

// The jail site a URL belongs to, or null if it's not one (or it's switched off).
function djSiteFor(href, settings) {
  let u;
  try {
    u = new URL(href);
  } catch (_) {
    return null;
  }
  const site = DJ_SITES.find((s) => s.match(u));
  if (!site) return null;
  if (!site.hidden && settings.sites[site.id] === false) return null;
  return site;
}
