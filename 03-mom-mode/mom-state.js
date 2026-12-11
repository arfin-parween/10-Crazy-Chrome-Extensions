// Mummy's rules as pure functions: no chrome.* calls, so they're unit-tested
// in Node. background.js is the only thing that writes this state.
// Needs lines.js loaded first (for momPickLine and MOM_LINES).

const MOM_DEFAULTS = {
  limitMinutes: 60, // break reminder after this much browsing without a break
  bedtimeOn: true,
  bedtime: "23:30",
  snoozeMinutes: 5,
  breakMinutes: 5,
  voiceOn: true
};
const MOM_WAKE_HOUR = 6; // night breaks last until 6 AM
const MOM_MAX_LEVEL = 3;

const MomState = {
  settings(stored) {
    return { ...MOM_DEFAULTS, ...(stored || {}) };
  },

  today(now) {
    const d = new Date(now);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  },

  fresh(now) {
    return {
      date: MomState.today(now),
      streakMinutes: 0, // browsing minutes since the last real break
      level: 0, // 0 = Mummy is happy, 1..3 = getting angrier
      snoozedUntil: null,
      breakUntil: null,
      say: null, // { id, text, hi, kind, night } — what she's saying right now
      stats: { visits: 0, snoozes: 0, breaks: 0 }
    };
  },

  // New day: fresh stats. Streak, level and breaks carry over midnight.
  normalize(state, now) {
    if (!state) return MomState.fresh(now);
    const s = { ...MomState.fresh(now), ...state };
    if (s.date !== MomState.today(now)) {
      s.date = MomState.today(now);
      s.stats = { visits: 0, snoozes: 0, breaks: 0 };
    }
    return s;
  },

  isNight(now, settings) {
    if (!settings.bedtimeOn) return false;
    const d = new Date(now);
    const mins = d.getHours() * 60 + d.getMinutes();
    const [h, m] = String(settings.bedtime).split(":").map(Number);
    const bed = h * 60 + (m || 0);
    const wake = MOM_WAKE_HOUR * 60;
    // Bedtime before midnight (23:30): night is 23:30–24:00 and 00:00–06:00.
    // Bedtime after midnight (01:00): night is 01:00–06:00.
    return bed > wake ? mins >= bed || mins < wake : mins >= bed && mins < wake;
  },

  nextWake(now) {
    const d = new Date(now);
    d.setHours(MOM_WAKE_HOUR, 0, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  },

  // 12-hour, the way she'd say it: "12:48 baj gaye", not "0:48".
  clock(now) {
    const d = new Date(now);
    return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
  },

  // Mummy appears (or comes back angrier) at `level`.
  appear(s, level, now, settings, rnd) {
    const night = MomState.isNight(now, settings);
    const lines = MOM_LINES[night ? "night" : "day"][level];
    const vars = { mins: s.streakMinutes, time: MomState.clock(now) };
    const say = { ...momPickLine(lines, vars, s.say && s.say.id, rnd), kind: "nag", night };
    return {
      ...s,
      level,
      snoozedUntil: null,
      say,
      stats: { ...s.stats, visits: s.stats.visits + 1 }
    };
  },

  // Called once a minute by the background. `active` = you're at the
  // computer (not idle 5+ min) and a Chrome window has focus.
  // Returns { state, spoke } where spoke is the line to say out loud, if any.
  tick(state, { now, active, settings, rnd = Math.random }) {
    let s = MomState.normalize(state, now);

    if (s.breakUntil) {
      if (now < s.breakUntil) return { state: s, spoke: null }; // on a break
      s = { ...s, breakUntil: null, streakMinutes: 0, level: 0, say: null };
    }

    if (!active) {
      // Away from the computer for 5+ minutes counts as a break. Mummy calms down.
      return { state: { ...s, streakMinutes: 0, level: 0, snoozedUntil: null, say: null }, spoke: null };
    }

    s = { ...s, streakMinutes: s.streakMinutes + 1 };
    if (s.snoozedUntil && now < s.snoozedUntil) return { state: s, spoke: null };

    if (s.level === 0) {
      const due = s.streakMinutes >= settings.limitMinutes || MomState.isNight(now, settings);
      if (!due) return { state: s, spoke: null };
      s = MomState.appear(s, 1, now, settings, rnd);
      return { state: s, spoke: s.say };
    }

    if (s.snoozedUntil) {
      // Snooze is over. She's back, and angrier.
      s = MomState.appear(s, Math.min(s.level + 1, MOM_MAX_LEVEL), now, settings, rnd);
      return { state: s, spoke: s.say };
    }
    return { state: s, spoke: null }; // she's on screen, waiting for an answer
  },

  // "Call Mummy now" from the popup.
  summon(state, now, settings, rnd = Math.random) {
    const s = MomState.normalize(state, now);
    const s2 = MomState.appear({ ...s, breakUntil: null }, Math.max(1, s.level), now, settings, rnd);
    return { state: s2, spoke: s2.say };
  },

  snooze(state, now, settings, rnd = Math.random) {
    const s = MomState.normalize(state, now);
    if (s.level === 0 || s.breakUntil) return { state: s, spoke: null };
    const say = { ...momPickLine(MOM_LINES.snooze, {}, null, rnd), kind: "snooze", night: s.say ? s.say.night : false };
    return {
      state: {
        ...s,
        snoozedUntil: now + settings.snoozeMinutes * 60000,
        say,
        stats: { ...s.stats, snoozes: s.stats.snoozes + 1 }
      },
      spoke: say
    };
  },

  startBreak(state, now, settings, rnd = Math.random) {
    const s = MomState.normalize(state, now);
    if (s.level === 0) return { state: s, spoke: null };
    const night = MomState.isNight(now, settings);
    const say = { ...momPickLine(night ? MOM_LINES.breakNight : MOM_LINES.breakDay, {}, null, rnd), kind: "break", night };
    return {
      state: {
        ...s,
        level: 0,
        snoozedUntil: null,
        streakMinutes: 0,
        breakUntil: night ? MomState.nextWake(now) : now + settings.breakMinutes * 60000,
        say,
        stats: { ...s.stats, breaks: s.stats.breaks + 1 }
      },
      spoke: say
    };
  },

  // "Kaam urgent hai" during a break: you get out, but it counts as a snooze,
  // so she comes back at level 2.
  endBreakEarly(state, now, settings, rnd = Math.random) {
    const s = MomState.normalize(state, now);
    if (!s.breakUntil) return { state: s, spoke: null };
    const say = { ...momPickLine(MOM_LINES.urgent, {}, null, rnd), kind: "snooze", night: s.say ? s.say.night : false };
    return {
      state: {
        ...s,
        breakUntil: null,
        level: 1,
        snoozedUntil: now + settings.snoozeMinutes * 60000,
        say,
        stats: { ...s.stats, snoozes: s.stats.snoozes + 1 }
      },
      spoke: say
    };
  },

  // What a tab should show right now: "nag", "break" or null.
  view(state, now) {
    if (!state) return null;
    if (state.breakUntil && now < state.breakUntil) return "break";
    if (state.level > 0 && !(state.snoozedUntil && now < state.snoozedUntil)) return "nag";
    return null;
  }
};

if (typeof module !== "undefined") module.exports = { MomState, MOM_DEFAULTS };
