// The Russian roulette show on the live board (#180): which phase the revolver
// is in, as a pure function of the board's `roulette` and the scene's phase
// ends. No DOM and no React, so it is unit tested without a browser.
//
// The server decides every outcome when the shot is due and the board only
// shows what it has received, so nothing here can show an outcome early. The
// state is { id, phase: "intro" | "aim" | "click" | "bang" | "done", index,
// aimReady }: index is the shot being played.

// A board that sees a show this soon after it started plays the intro; one that
// joins later goes straight to the current shot.
export const JOIN_INTRO_MS = 1500;

const RESULTS = ["click", "bang"];
const done = (id) => ({ id, phase: "done", index: -1, aimReady: false });
const aimAt = (id, index) => (index < 0 ? done(id) : { id, phase: "aim", index, aimReady: false });

/** The first shot still waiting for its outcome, or -1. */
export function currentShot(roulette) {
  return roulette?.shots?.findIndex((s) => s.outcome === "pending") ?? -1;
}

/** A show seen for the first time, at serverNowMs on the server's clock. */
export function startShow(roulette, serverNowMs) {
  const k = currentShot(roulette);
  if (k < 0) return done(roulette.id); // already over: the board just shows the result
  if (serverNowMs < Date.parse(roulette.startsAt) + JOIN_INTRO_MS) return { id: roulette.id, phase: "intro", index: k, aimReady: false };
  return aimAt(roulette.id, k);
}

// After the shot at index, a later shot already has a result: the board fell
// behind (a hidden tab, a late reconnect), so it shows the current state.
const behind = (roulette, index) => roulette.shots.slice(index + 1).some((s) => RESULTS.includes(s.outcome));

/** New board data. hidden: the page cannot show anything right now; serverNowMs
 * is the server's clock, for a show seen for the first time. */
export function showData(state, roulette, hidden = false, serverNowMs = Date.now()) {
  if (!roulette || roulette.id !== state?.id) {
    if (state && RESULTS.includes(state.phase)) return state; // let the shot finish playing
    return roulette ? startShow(roulette, serverNowMs) : state && done(state.id);
  }
  if (state.phase !== "aim") return state;
  const shot = roulette.shots[state.index];
  if (!shot || shot.outcome === "pending") return state;
  if (shot.outcome === "skipped" || hidden || behind(roulette, state.index)) return aimAt(state.id, currentShot(roulette));
  return state.aimReady ? { ...state, phase: shot.outcome } : state; // the aim plays out first
}

/** The scene finished playing a phase. */
export function showPhaseEnd(state, ended, roulette) {
  if (!state || ended !== state.phase) return state;
  if (ended === "intro") return aimAt(state.id, currentShot(roulette));
  if (ended === "aim") {
    const ready = { ...state, aimReady: true };
    return showData(ready, roulette, false);
  }
  if (RESULTS.includes(ended)) return aimAt(state.id, currentShot(roulette));
  return state;
}

export const showing = (state) => !!state && state.phase !== "done";
