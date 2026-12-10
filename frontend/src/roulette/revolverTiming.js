// Timing and animation state for the revolver scene. Pure functions of time: no
// DOM, no three.js. The 3D scene and the 2D fallback share these durations, so
// onPhaseEnd fires at the same moment whichever renderer is showing, and tests
// can check the choreography without a browser.
//
// Phases (driven from outside by the parent, which owns all game logic):
//   intro  the cylinder swings out, every chamber is emptied, ONE round is loaded,
//          the cylinder closes and is spun. Plays once per show.
//   aim    the gun points at a target; the cylinder spins until the phase changes
//          (it can hold for as long as the parent is waiting for the outcome).
//   click  the hammer falls on an empty chamber: nothing happens.
//   bang   the hammer falls: muzzle flash, recoil, the target reacts.

export const PHASES = ["intro", "aim", "click", "bang"];

export const INTRO_MS = 8000;
export const AIM_MS = 1800; // the aim transition; the scene then holds and keeps spinning
export const CLICK_MS = 1200;
export const BANG_MS = 1800; // aim + bang = 3.6 s, inside the 4 s budget

// prefers-reduced-motion: no flash, recoil or spinning, and shorter holds.
export const REDUCED_MS = { intro: 2000, aim: 400, click: 600, bang: 600 };

export const CHAMBERS = 6;
export const LOADED_CHAMBER = 0;

export const isPhase = (value) => PHASES.includes(value);

/** How long a phase's animation lasts before onPhaseEnd fires. */
export function phaseDuration(phase, reduced = false) {
  if (reduced) return REDUCED_MS[phase] ?? REDUCED_MS.aim;
  return { intro: INTRO_MS, aim: AIM_MS, click: CLICK_MS, bang: BANG_MS }[phase] ?? AIM_MS;
}

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2); // in-out cubic
export const easeOut = (x) => 1 - Math.pow(1 - x, 3);

// Intro timeline, in ms.
const SWING_OUT = 900;
const FIRST_DROP = 1100;
const DROP_STEP = 250;
const DROP_LEN = 600;
const LOAD_START = 3300;
const LOAD_LEN = 2000;
const CLOSE_START = 5400;
const CLOSE_LEN = 1100;
const SPIN_START = 6500;
const SPIN_LEN = 1500;

/**
 * Intro state at `ms` into the intro (clamped to 0..8000 ms).
 *   swing   0 closed .. 1 swung fully out
 *   drop[i] 0 chamber i still loaded .. 1 its round is out and gone
 *   load    0 .. 1: the single new round travelling into its chamber
 *   spin    the cylinder's rotation about its axis, in radians
 * Every other phase starts from the end state (swing 0, all dropped, loaded).
 */
export function introState(ms) {
  const t = Math.min(INTRO_MS, Math.max(0, ms));
  const swingOut = ease(clamp01(t / SWING_OUT));
  const swingIn = ease(clamp01((t - CLOSE_START) / CLOSE_LEN));
  return {
    swing: swingOut * (1 - swingIn),
    drop: Array.from({ length: CHAMBERS }, (_, i) => clamp01((t - FIRST_DROP - i * DROP_STEP) / DROP_LEN)),
    load: ease(clamp01((t - LOAD_START) / LOAD_LEN)),
    loadShown: t >= LOAD_START - 100,
    spin: easeOut(clamp01((t - SPIN_START) / SPIN_LEN)) * Math.PI * 2 * 2.5,
  };
}

export const INTRO_END = introState(INTRO_MS);

/** Aim transition at `ms` into the aim phase. */
export function aimState(ms, reduced = false) {
  if (reduced) return { appear: 1, camera: 1, spinSpeed: 0 };
  return { appear: ease(clamp01(ms / 900)), camera: ease(clamp01(ms / AIM_MS)), spinSpeed: 9 }; // rad/s
}

/** The hammer falls and nothing happens. hammer: 0 cocked .. 1 fallen. */
export function clickState(ms, reduced = false) {
  return { hammer: reduced ? 1 : ease(clamp01(ms / 180)), flash: 0, kick: 0, shake: 0, marked: false };
}

/** The shot. flash and kick are 0 in reduced motion; the target is still marked. */
export function bangState(ms, reduced = false) {
  const hammer = reduced ? 1 : ease(clamp01(ms / 120));
  if (reduced) return { hammer, flash: 0, kick: 0, shake: 0, marked: ms >= 120 };
  const flash = ms < 40 ? ms / 40 : Math.max(0, 1 - (ms - 40) / 220);
  const kick = ms < 60 ? ms / 60 : Math.exp(-(ms - 60) / 260) * Math.cos((ms - 60) / 90);
  const shake = Math.exp(-ms / 350) * Math.sin(ms / 28);
  return { hammer, flash, kick, shake, marked: ms >= 120 };
}

/** The state of a given phase at `ms` into it, for the 2D fallback and tests. */
export function phaseState(phase, ms, reduced = false) {
  switch (phase) {
    case "intro":
      return reduced ? { ...INTRO_END } : introState(ms);
    case "aim":
      return aimState(ms, reduced);
    case "click":
      return clickState(ms, reduced);
    case "bang":
      return bangState(ms, reduced);
    default:
      return {};
  }
}
