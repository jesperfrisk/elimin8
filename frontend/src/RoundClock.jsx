import React from "react";
import { formatRemaining, useCountdown } from "./Timer";
import "./RoundClock.css";

// The round countdown (#176), shown to players, on the live board (also while it
// is dark) and to the organizer. It is deliberately labelled "Round N" and never
// "Time left", which is the whole game's clock. `round` is the server's
// { number, endsAt, remainingSeconds } and is null when no round is running, so
// games without rounds show nothing new.
//
// The server ends the round by itself, within a few seconds of zero, and every
// screen then receives the new round live. Until it arrives the clock says
// "Next round…" instead of sitting on 00:00:00.

export function RoundTime({ round }) {
  const left = useCountdown(round.remainingSeconds, round.endsAt);
  return left > 0 ? formatRemaining(left) : "Next round…";
}

// A player's Hunt header.
export function HuntRound({ round }) {
  if (!round) return null;
  return (
    <p className="round-clock hunt-round">
      <span>Round {round.number}</span>
      <strong role="timer" aria-label="Round countdown" data-testid="round-countdown">
        <RoundTime round={round} />
      </strong>
    </p>
  );
}

// The organizer's heading; the same numbers as the players see.
export function OrganizerRound({ round }) {
  if (!round) return null;
  return (
    <p className="round-clock organizer-round">
      <span>Round {round.number}</span>
      <strong role="timer" aria-label="Round countdown" data-testid="round-countdown">
        <RoundTime round={round} />
      </strong>
    </p>
  );
}

// The lit live board's header, next to the game's "Time left".
export function BoardRound({ round }) {
  if (!round) return null;
  return (
    <div className="board-stat board-round">
      <span>Round {round.number}</span>
      <strong role="timer" aria-label="Round countdown" data-testid="board-round-countdown">
        <RoundTime round={round} />
      </strong>
    </div>
  );
}

// The dark board: one small line under the numbers or the clock, so it stays dark.
export function DarkRound({ round }) {
  if (!round) return null;
  return (
    <p className="dark-round" data-testid="dark-round">
      <span>Round {round.number}</span>
      <strong role="timer" aria-label="Round countdown">
        <RoundTime round={round} />
      </strong>
    </p>
  );
}
