import React, { useEffect, useState } from "react";
import { formatRemaining, useCountdown } from "./Timer";
import { DarkRound } from "./RoundClock";
import "./BoardDark.css";

// The dark live board (#173). It never shows a name, a photo or who is alive;
// the server does not send them (Board.jsx gets `dark` and no players).

// Pairs of eyes blinking in the dark. A fixed pool of elements: each pair
// moves somewhere new when its CSS animation starts over, while it is
// invisible. No timers and no state, so it can run on a TV for hours. How many
// there are, and where, is random or fixed and says nothing about the game.
const PAIRS = 7;
const between = (min, max) => min + Math.random() * (max - min);

function eyePlace() {
  // Keep clear of the clock in the middle: above or below it.
  const top = Math.random() < 0.5 ? between(4, 30) : between(68, 90);
  return { left: `${between(4, 90)}%`, top: `${top}%`, "--size": between(0.6, 1.5).toFixed(2) };
}
function moveEyes(e) {
  if (e.target !== e.currentTarget) return; // an eyelid inside, not the pair
  for (const [key, value] of Object.entries(eyePlace())) e.currentTarget.style.setProperty(key, value);
}

function Eyes() {
  const [pairs] = useState(() =>
    Array.from({ length: PAIRS }, () => {
      const seconds = between(8, 15);
      // A negative delay starts each pair at a different point of its cycle.
      return { ...eyePlace(), "--cycle": `${seconds.toFixed(1)}s`, "--delay": `${-between(0, seconds).toFixed(1)}s` };
    }));
  return (
    <div className="dark-eyes" aria-hidden="true">
      {pairs.map((style, i) => (
        <div key={i} className="dark-pair" style={style} onAnimationIteration={moveEyes}>
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}

function TimeLeft({ timer }) {
  const left = useCountdown(timer.remainingSeconds, timer.endsAt);
  return (
    <>
      <span>Time left</span>
      <strong role="timer" data-testid="board-countdown">{formatRemaining(left)}</strong>
    </>
  );
}

// A game without a time limit shows the time of day.
function TimeOfDay() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return <strong data-testid="board-clock">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</strong>;
}

export function BoardDark({ board }) {
  if (board.dark === "counts") {
    return (
      <main className="board-main board-dark counts" aria-label="Dark board">
        <div className="dark-numbers" role="status">
          {/* Re-keyed on every change so the numbers visibly tick. */}
          <div className="alive">
            <strong key={board.activeCount} data-testid="dark-alive">{board.activeCount}</strong>
            <span>alive</span>
          </div>
          <div className="out">
            <strong key={board.outCount} data-testid="dark-out">{board.outCount}</strong>
            <span>out</span>
          </div>
        </div>
        <DarkRound round={board.round} />
      </main>
    );
  }
  const timer = board.timer;
  return (
    <main className="board-main board-dark black" aria-label="Dark board">
      <Eyes />
      <div className="dark-clock">
        {timer?.endsAt && timer.remainingSeconds != null ? <TimeLeft timer={timer} /> : <TimeOfDay />}
        <DarkRound round={board.round} />
      </div>
    </main>
  );
}

// The moment the board goes dark, over the flickering tiles.
export function LightsOut({ ms }) {
  return (
    <div className="lights-out-title" role="status" style={{ "--moment": `${ms}ms` }}>
      <strong>Lights out</strong>
    </div>
  );
}
