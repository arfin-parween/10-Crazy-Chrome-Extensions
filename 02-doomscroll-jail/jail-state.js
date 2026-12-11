// The jail's rules as pure functions: no chrome.* calls, so they can be
// unit-tested in Node. background.js is the only thing that writes state.

const MAX_TICK_SECONDS = 30; // ignore bogus jumps (sleeping laptop, clock change)
const MAX_QUESTIONS = 3;

const JailState = {
  today(now) {
    const d = new Date(now);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  },

  fresh(now) {
    return {
      date: JailState.today(now),
      usedSeconds: 0,
      locked: false,
      lockCount: 0, // times locked today; each lock needs one more answer
      questionsNeeded: 0,
      questionsSolved: 0,
      bailsToday: 0,
      wrongToday: 0
    };
  },

  // A new day wipes the slate clean, even mid-sentence.
  normalize(state, now) {
    if (!state || state.date !== JailState.today(now)) return JailState.fresh(now);
    return { ...JailState.fresh(now), ...state };
  },

  addTime(state, seconds, limitSeconds) {
    if (state.locked) return state;
    const add = Math.max(0, Math.min(Number(seconds) || 0, MAX_TICK_SECONDS));
    const usedSeconds = state.usedSeconds + add;
    if (usedSeconds < limitSeconds) return { ...state, usedSeconds };
    const lockCount = state.lockCount + 1;
    return {
      ...state,
      usedSeconds: limitSeconds,
      locked: true,
      lockCount,
      questionsNeeded: Math.min(lockCount, MAX_QUESTIONS),
      questionsSolved: 0
    };
  },

  answer(state, correct) {
    if (!state.locked) return state;
    if (!correct) return { ...state, wrongToday: state.wrongToday + 1 };
    const questionsSolved = state.questionsSolved + 1;
    if (questionsSolved < state.questionsNeeded) return { ...state, questionsSolved };
    // Bail paid: a fresh budget, but the next sentence will be longer.
    return {
      ...state,
      locked: false,
      usedSeconds: 0,
      questionsSolved: 0,
      questionsNeeded: 0,
      bailsToday: state.bailsToday + 1
    };
  }
};

if (typeof module !== "undefined") module.exports = { JailState };
