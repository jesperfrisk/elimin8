import React, { useEffect, useRef, useState } from "react";
import { getBoardSound } from "./boardSound";
import { showData, showPhaseEnd, showing } from "./rouletteShow";
import { RevolverScene } from "./roulette/RevolverScene";
import "./BoardRoulette.css";

// The Russian roulette show on the live board (#180), on the TV page and in the
// embedded Board tab. While the board reports a show the revolver covers the
// board: the intro once, then each participant in turn. "Aim" holds until the
// server has resolved the shot, then click or bang. On a dark board (both
// styles) the target is an anonymous silhouette and no name is shown; the
// server sends no player then either. The phase logic is in rouletteShow.js.
//
// onShowing(true | false) tells the board when the show starts and ends, so its
// own moments (a withdrawal, the winner flourish) wait until it is over.

const SOUNDS = { intro: "rouletteSpin", aim: "rouletteSpin", click: "rouletteClick", bang: "rouletteBang" };

export function BoardRoulette({ board, skew = 0, onShowing }) {
  const roulette = board.roulette ?? null;
  const dark = !!board.dark;
  const [state, setState] = useState(null);
  const latest = useRef(roulette);
  latest.current = roulette;
  // Every change of the show or of an outcome is new data for the phase logic.
  const key = roulette ? `${roulette.id}:${roulette.shots.map((s) => s.outcome).join(",")}` : "none";
  useEffect(() => {
    setState((s) => showData(s, latest.current, document.visibilityState === "hidden", Date.now() + skew));
  }, [key, skew]);

  const active = showing(state);
  useEffect(() => {
    onShowing?.(active);
  }, [active, onShowing]);
  useEffect(() => () => onShowing?.(false), [onShowing]);

  const sound = getBoardSound();
  useEffect(() => {
    if (active && SOUNDS[state.phase]) sound.play(SOUNDS[state.phase]);
  }, [active, state?.phase, state?.index]);

  if (!active) return null;
  const shot = roulette?.shots?.[state.index] ?? null;
  const total = roulette?.total ?? roulette?.shots?.length ?? 0;
  // Named on a lit board only. The server sends no player while it is dark.
  const target = !dark && state.phase !== "intro" && shot?.player ? shot.player : null;
  const caption =
    state.phase === "intro"
      ? `${total} ${total === 1 ? "player takes" : "players take"} a shot`
      : `Shot ${state.index + 1} of ${total}`;
  const result = state.phase === "click" ? "Click." : state.phase === "bang" ? "BANG." : "";
  const who = target?.name;
  return (
    <section className={`board-roulette phase-${state.phase}`} aria-label="Russian roulette" data-testid="board-roulette" data-phase={state.phase}>
      <RevolverScene
        phase={state.phase}
        target={target}
        onPhaseEnd={(ended) => setState((s) => showPhaseEnd(s, ended, latest.current))}
        className="board-roulette-scene"
      />
      <div className="board-roulette-caption">
        <p className="board-roulette-title">
          Russian roulette <span aria-hidden="true">·</span> <span data-testid="roulette-counter">{caption}</span>
        </p>
        {who && <p className="board-roulette-name" data-testid="roulette-name">{who}</p>}
        <p className={`board-roulette-result ${state.phase}`} role="status" aria-live="polite" data-testid="roulette-result">
          {result && (who ? `${result} ${state.phase === "bang" ? `${who} is out.` : `${who} survives.`}` : result)}
        </p>
      </div>
    </section>
  );
}
