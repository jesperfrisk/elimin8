import React, { useEffect } from "react";
import "./RouletteStatus.css";

// Russian roulette on a player's phone (#178). Text only; the 3D show is the
// live board's. Everything comes from the player's own view:
// - me.roulette { dueAt, outcome }: this player's shot in the running show. The
//   server only fills in the outcome once the shot is due, so nothing here can
//   show it early.
// - huntPaused: a show is running (everybody gets it).
// - me.rouletteSafe: during a round with roulette, whether a kill confirmed
//   this round keeps them out of it. Absent in games without roulette.

function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // not supported: the text says it all
  }
}

// The last outcome seen of each shot, for this page load.
const seenOutcomes = new Map();

// The show: "you are in it" and your own result, or "the hunt is paused".
export function RouletteStatus({ game }) {
  const mine = game.status === "active" || game.me?.roulette ? game.me?.roulette : null;
  const outcome = mine?.outcome;
  const resolved = outcome === "click" || outcome === "bang";
  // Vibrate when the result arrives, not when a reload finds it already there.
  // Kept outside the component: a BANG swaps the Hunt view for the eliminated
  // card, which mounts a new RouletteStatus.
  const shotKey = mine ? `${game.id}:${mine.dueAt}` : null;
  useEffect(() => {
    if (!shotKey) return;
    const before = seenOutcomes.get(shotKey);
    if (before !== undefined && before !== outcome && resolved) vibrate(outcome === "bang" ? [400, 120, 400] : 80);
    seenOutcomes.set(shotKey, outcome);
  }, [shotKey, resolved, outcome]);

  if (mine) {
    return (
      <section className={`panel roulette-status roulette-${outcome}`} aria-label="Russian roulette" data-testid="roulette-status">
        <div role="status" aria-live="assertive" aria-atomic="true">
          {outcome === "bang" ? (
            <>
              <h3>BANG. You are out.</h3>
              <p>Russian roulette eliminated you. No kill was counted.</p>
            </>
          ) : outcome === "click" ? (
            <>
              <h3>Click. You survived.</h3>
              <p>The hunt goes on when the roulette is over.</p>
            </>
          ) : outcome === "skipped" ? (
            <h3>The roulette is over for you.</h3>
          ) : (
            <>
              <h3>You are in the roulette…</h3>
              <p>You had no kill this round, so you take one shot: a 1 in 6 chance of being out. Wait for your turn.</p>
            </>
          )}
        </div>
      </section>
    );
  }
  if (game.status === "active" && game.huntPaused) {
    return (
      <section className="panel roulette-status roulette-paused" aria-label="Russian roulette" data-testid="roulette-status">
        <div role="status" aria-live="polite">
          <h3>The hunt is paused</h3>
          <p>Russian roulette is under way. Reporting opens again when it is over.</p>
        </div>
      </section>
    );
  }
  return null;
}

// Under the round clock on Hunt: whether this round still needs a kill.
export function RouletteWarning({ game }) {
  const safe = game.me?.rouletteSafe;
  if (safe == null || game.huntPaused) return null;
  return (
    <p className={`roulette-warning ${safe ? "is-safe" : "needs-kill"}`} role="status" data-testid="roulette-warning">
      {safe
        ? "You are safe from the Russian roulette this round."
        : "You need a kill this round to stay out of the Russian roulette."}
    </p>
  );
}
