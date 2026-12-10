// Sound effects, synthesised with the Web Audio API (no audio files)

const STORAGE_KEY = "marblemath_sound";
const MASTER_VOLUME = 0.35;

// Marble pops rise through a major pentatonic scale across one row of ten,
// so counting up to ten is audible
const POP_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];

let ctx = null;
let master = null;
let enabled = localStorage.getItem(STORAGE_KEY) !== "off";

function getContext() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = MASTER_VOLUME;
    master.connect(ctx.destination);
  }
  return ctx;
}

// Browsers only allow audio after a user gesture: create or resume the
// context on every tap/click/key (cheap, and covers mobile re-suspending it)
function unlock() {
  if (!enabled) return;
  const c = getContext();
  if (c && c.state === "suspended") c.resume();
}
["pointerdown", "touchstart", "keydown"].forEach((type) =>
  document.addEventListener(type, unlock, { capture: true, passive: true }),
);

// Play one note. `delay` and `duration` in seconds.
function tone(freq, { delay = 0, duration = 0.15, type = "sine", volume = 0.5, slideTo = null } = {}) {
  if (!enabled) return;
  const c = getContext();
  if (!c || c.state !== "running") return;

  const start = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);

  // Quick attack, exponential decay: soft, bell-like, no clicks
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(master);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function arpeggio(freqs, { step = 0.08, duration = 0.3, type = "triangle", volume = 0.4 } = {}) {
  freqs.forEach((f, i) => tone(f, { delay: i * step, duration, type, volume }));
}

const sound = {
  // A marble lands; `position` is 0-9 within the current ten
  marble(position) {
    tone(POP_SCALE[position % 10], { duration: 0.07, volume: 0.25 });
  },

  // A row of ten is complete
  ten() {
    tone(1046.5, { duration: 0.35, type: "triangle", volume: 0.35 });
    tone(1318.51, { delay: 0.05, duration: 0.4, type: "triangle", volume: 0.3 });
  },

  // Ten rows collapse into a hundred: run up, held chord, sparkle on top
  hundred() {
    arpeggio([523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], { step: 0.07, duration: 0.35, volume: 0.4 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f) =>
      tone(f, { delay: 0.42, duration: 1.2, type: "triangle", volume: 0.22 }),
    );
    [2093.0, 2637.02, 3135.96].forEach((f, i) =>
      tone(f, { delay: 0.45 + i * 0.06, duration: 0.25, volume: 0.12 }),
    );
  },

  // Ten hundreds collapse into a thousand: a longer fanfare, two chords
  thousand() {
    arpeggio([392.0, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0], { step: 0.07, duration: 0.4, volume: 0.4 });
    [392.0, 523.25, 659.25, 783.99].forEach((f) =>
      tone(f, { delay: 0.6, duration: 0.5, type: "triangle", volume: 0.22 }),
    );
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f) =>
      tone(f, { delay: 1.0, duration: 1.8, type: "triangle", volume: 0.22 }),
    );
    [2093.0, 2637.02, 3135.96, 4186.01].forEach((f, i) =>
      tone(f, { delay: 1.05 + i * 0.06, duration: 0.3, volume: 0.12 }),
    );
  },

  // Rises one semitone per answer in the streak (1 = no streak), so a streak
  // can be heard building; small steps keep it subtle (9 semitones at 10)
  correct(streakStep = 1) {
    const semitones = Math.min(Math.max(streakStep, 1), 10) - 1;
    const shift = Math.pow(2, semitones / 12);
    tone(659.25 * shift, { duration: 0.12, volume: 0.35 });
    tone(880.0 * shift, { delay: 0.1, duration: 0.2, volume: 0.35 });
  },

  // Mini-game solved: a "ta-da" (pickup note, held bright chord, sparkle),
  // distinct from both a normal correct answer and the hundred's run
  miniGameWon() {
    tone(783.99, { duration: 0.1, volume: 0.35 });
    tone(783.99, { delay: 0.12, duration: 0.1, volume: 0.35 });
    [1046.5, 1318.51, 1567.98].forEach((f) =>
      tone(f, { delay: 0.26, duration: 0.9, type: "triangle", volume: 0.25 }),
    );
    [2093.0, 2637.02, 3135.96, 4186.01].forEach((f, i) =>
      tone(f, { delay: 0.3 + i * 0.05, duration: 0.2, volume: 0.1 }),
    );
  },

  // A streak of several answers was lost: a short falling fizzle after the "wrong" bonk
  streakLost() {
    tone(700, { delay: 0.25, duration: 0.35, volume: 0.25, slideTo: 180 });
  },

  // Gentle, not harsh: a soft low "bonk"
  wrong() {
    tone(220, { duration: 0.28, type: "triangle", volume: 0.45, slideTo: 150 });
  },

  levelUp() {
    arpeggio([523.25, 659.25, 783.99, 1046.5, 1318.51], { step: 0.09, duration: 0.35, volume: 0.35 });
  },

  // A mini-game pops up: quick sparkle
  miniGame() {
    [1318.51, 1567.98, 1760.0, 2093.0].forEach((f, i) =>
      tone(f, { delay: i * 0.05, duration: 0.15, volume: 0.2 }),
    );
  },

  // Starts after a pause so it doesn't overlap the "wrong" sound that precedes it
  gameOver() {
    [783.99, 659.25, 523.25, 392.0].forEach((f, i) =>
      tone(f, { delay: 0.4 + i * 0.18, duration: 0.45, volume: 0.35 }),
    );
  },

  // New personal record: bright fanfare ending on a held chord
  record() {
    arpeggio([783.99, 1046.5, 1318.51, 1567.98], { step: 0.1, duration: 0.3, volume: 0.35 });
    [1046.5, 1318.51, 1567.98, 2093.0].forEach((f) =>
      tone(f, { delay: 0.45, duration: 1.3, type: "triangle", volume: 0.2 }),
    );
  },

  // One soft tick while the final score counts up
  tick() {
    tone(1567.98, { duration: 0.04, volume: 0.12 });
  },

  isEnabled() {
    return enabled;
  },

  setEnabled(value) {
    enabled = value;
    localStorage.setItem(STORAGE_KEY, value ? "on" : "off");
    if (value) unlock();
  },
};

export { sound };
