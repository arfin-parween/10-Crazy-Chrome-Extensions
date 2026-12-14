// Cursor Pet's rules as pure functions: no DOM and no chrome.* calls, so
// they're unit-tested in Node. content.js calls step() once per frame.

const CP_DEFAULTS = {
  enabled: true,
  pet: "billi",
  size: "medium",
  speed: "normal",
  sleepAfter: 30, // seconds without mouse or keyboard
  pausedSites: []
};
const CP_SIZES = { small: 40, medium: 56, large: 72 }; // px
const CP_SPEEDS = { chill: 120, normal: 240, zoomies: 480 }; // px per second
const CP_SLEEP_OPTIONS = [15, 30, 60, 120];
const CP_MAX_DT = 0.1; // a frame after a long pause (tab switch) counts as 0.1 s
const CP_WAKE_MS = 900; // stretch before following again
const CP_HAPPY_MS = 1200; // hearts after a click
const CP_START_GAP = 10; // sitting pet waits until the cursor is this much further away
const CP_PX_TO_M = 0.0254 / 96; // CSS pixels are 1/96 inch

const PetState = {
  settings(stored) {
    const s = { ...CP_DEFAULTS, ...(stored || {}) };
    if (!(s.size in CP_SIZES)) s.size = CP_DEFAULTS.size;
    if (!(s.speed in CP_SPEEDS)) s.speed = CP_DEFAULTS.speed;
    if (!CP_SLEEP_OPTIONS.includes(Number(s.sleepAfter))) s.sleepAfter = CP_DEFAULTS.sleepAfter;
    s.sleepAfter = Number(s.sleepAfter);
    if (!Array.isArray(s.pausedSites)) s.pausedSites = [];
    return s;
  },

  size: (settings) => CP_SIZES[settings.size],

  // How close it gets before sitting down: a little more than its own size.
  stopDistance: (settings) => Math.round(CP_SIZES[settings.size] * 0.9),

  create(x, y, now) {
    return { x, y, facing: -1, mode: "sit", since: now, walked: 0 };
  },

  // One frame. input: { now, dt (seconds), cursor: {x, y} | null,
  // lastActivity (ms), poked (bool), view: {w, h} }.
  // Returns the new pet, plus `napped` when it just fell asleep.
  step(pet, input, settings) {
    const { now, cursor, view } = input;
    const dt = Math.max(0, Math.min(input.dt, CP_MAX_DT));
    const p = { ...pet, napped: false };
    const enter = (mode) => {
      if (p.mode !== mode) {
        p.mode = mode;
        p.since = now;
      }
    };

    if (input.poked) {
      p.mode = "happy";
      p.since = now;
      return PetState.clamp(p, view, settings);
    }
    if (p.mode === "happy" && now - p.since < CP_HAPPY_MS) return p;

    const idle = now - input.lastActivity >= settings.sleepAfter * 1000;
    if (idle) {
      if (p.mode !== "sleep") p.napped = true;
      enter("sleep");
      return p;
    }
    if (p.mode === "sleep") {
      enter("wake");
      return p;
    }
    if (p.mode === "wake" && now - p.since < CP_WAKE_MS) return p;

    if (!cursor) {
      enter("sit");
      return p;
    }
    const dx = cursor.x - p.x;
    const dy = cursor.y - p.y;
    const dist = Math.hypot(dx, dy);
    const stop = PetState.stopDistance(settings);
    // A sitting pet only gets up when the cursor is clearly further away,
    // so it doesn't twitch when the mouse wiggles. A walking pet counts as
    // arrived within half a pixel: on a diagonal, rounding leaves it a hair
    // short forever, walking on the spot.
    const startAt = p.mode === "walk" ? stop + 0.5 : stop + CP_START_GAP;
    if (dist <= startAt) {
      enter("sit");
      return p;
    }
    const move = Math.min(CP_SPEEDS[settings.speed] * dt, dist - stop);
    p.x += (dx / dist) * move;
    p.y += (dy / dist) * move;
    p.walked += move;
    if (Math.abs(dx) > 2) p.facing = dx > 0 ? 1 : -1;
    enter("walk");
    return PetState.clamp(p, view, settings);
  },

  // Keep the whole pet on screen.
  clamp(p, view, settings) {
    if (!view) return p;
    const half = CP_SIZES[settings.size] / 2;
    return {
      ...p,
      x: Math.min(Math.max(p.x, half), Math.max(half, view.w - half)),
      y: Math.min(Math.max(p.y, half), Math.max(half, view.h - half))
    };
  },

  today(now) {
    const d = new Date(now);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  },

  // Today's walked pixels, naps and pets. Resets at midnight.
  addStats(stats, delta, now) {
    const today = PetState.today(now);
    const s = stats && stats.date === today ? stats : { date: today, px: 0, naps: 0, pets: 0 };
    return {
      date: today,
      px: s.px + Math.max(0, delta.px || 0),
      naps: s.naps + Math.max(0, delta.naps || 0),
      pets: s.pets + Math.max(0, delta.pets || 0)
    };
  },

  // 40 cm, 12.4 m, 1.27 km
  distance(px) {
    const m = px * CP_PX_TO_M;
    if (m >= 1000) return `${(m / 1000).toFixed(2)} km`;
    if (m >= 1) return `${m.toFixed(1)} m`;
    return `${Math.round(m * 100)} cm`;
  },

  host(url) {
    try {
      const u = new URL(url);
      return u.protocol === "file:" ? "local files" : u.hostname.replace(/^www\./, "");
    } catch (_) {
      return "";
    }
  }
};

if (typeof module !== "undefined") module.exports = { PetState, CP_DEFAULTS, CP_SIZES, CP_SPEEDS, CP_SLEEP_OPTIONS, CP_WAKE_MS, CP_HAPPY_MS, CP_START_GAP, CP_PX_TO_M };
