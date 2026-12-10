import React, { useEffect, useRef, useState } from "react";

// Shown on the Hunt view after this player's target or mission changed without
// them doing anything: an organizer reroll, or their target leaving the game. The server only sends me.assignmentChangedAt to the affected player,
// and the notice never says why or who else was affected. Dismissal is stored
// per marker, so a later reroll (a new marker) shows the notice again.

const VIBRATION = [200];

function dismissedKey(game) {
  return `elimin8.rerollSeen.${game.id}.${game.me?.id}`;
}

function readDismissed(game) {
  try {
    return window.localStorage.getItem(dismissedKey(game)) || "";
  } catch {
    return "";
  }
}

export function RerollNotice({ game }) {
  const marker = game.me?.assignmentChangedAt || "";
  const [dismissed, setDismissed] = useState(() => readDismissed(game));
  const vibratedFor = useRef("");
  const visible = Boolean(marker) && dismissed !== marker;
  useEffect(() => {
    if (visible && vibratedFor.current !== marker) {
      vibratedFor.current = marker;
      try {
        navigator.vibrate?.(VIBRATION);
      } catch {
        /* vibration is a bonus, never an error */
      }
    }
  }, [visible, marker]);
  function dismiss() {
    try {
      window.localStorage.setItem(dismissedKey(game), marker);
    } catch {
      /* the notice then returns on reload; harmless */
    }
    setDismissed(marker);
  }
  return (
    <div aria-live="polite">
      {visible && (
        <section className="panel private-mission reroll-notice" aria-label="Assignment changed" data-testid="reroll-notice">
          <h3>You have a new target or mission</h3>
          <p>Check your victim and mission below.</p>
          <button className="secondary compact" onClick={dismiss}>
            Got it
          </button>
        </section>
      )}
    </div>
  );
}
