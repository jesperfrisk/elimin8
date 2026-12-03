import React, { useEffect, useRef, useState } from "react";
import { request } from "./api";

// "Were you eliminated?" must not be missed, so while a claim against this player
// is pending it is a banner pinned to the top of every game screen (Hunt, Team,
// Board, Me, and the plain game page), with Accept and Decline right in it. It
// appears live over MQTT, is there when the app is opened later, stays until the
// claim is answered, cancelled or resolved, and vibrates the phone when it shows.
//
// The live region wrapper is always rendered, even when empty: a screen reader
// only announces content that is inserted into an existing live region.

const VIBRATION = [250, 100, 250];

export function ConfirmEliminationBanner({ game, access, action, busy }) {
  const [error, setError] = useState("");
  const vibratedFor = useRef(null);
  const me = game.me;
  const incoming =
    access.role === "player" && game.status === "active"
      ? (game.eliminations || []).find((c) => c.status === "pending" && c.victimId === me?.id)
      : undefined;
  const incomingId = incoming?.id;
  useEffect(() => {
    setError("");
    // Once per claim, not on every refresh, and only where the browser supports it
    // (it may also refuse before the player has touched the page).
    if (incomingId && vibratedFor.current !== incomingId) {
      vibratedFor.current = incomingId;
      try {
        navigator.vibrate?.(VIBRATION);
      } catch {
        /* vibration is a bonus, never an error */
      }
    }
  }, [incomingId]);
  if (access.role !== "player" || !me) return null;
  const killer = (game.participants || []).find((p) => p.id === incoming?.killerId)?.name || "A player";
  const respond = (accept) =>
    action(async () => {
      setError("");
      try {
        await request(`/api/games/${game.id}/eliminations/${incoming.id}/response`, {
          method: "POST",
          token: access.token,
          body: { accept },
        });
      } catch (e) {
        // Shown here, in the banner, where the player is looking; the claim stays open.
        setError(e.message);
      }
    });
  return (
    <div className="elimination-banner-live" aria-live="assertive" aria-atomic="true">
      {incoming && (
        <section className="elimination-banner" aria-label="Elimination confirmation">
          <h2>Were you eliminated?</h2>
          {incoming.mission ? (
            <>
              <p className="elimination-banner-claim">
                <strong>{killer}</strong> says they got you with the mission:
              </p>
              <blockquote className="elimination-banner-mission">{incoming.mission}</blockquote>
              <p>Accepting eliminates you.</p>
            </>
          ) : (
            <p>
              <strong>{killer}</strong> says they got you. Accepting eliminates you.
            </p>
          )}
          {error && (
            <p className="elimination-banner-error" role="alert">
              {error}
            </p>
          )}
          <div className="elimination-banner-actions">
            <button aria-label="Accept elimination" disabled={busy} onClick={() => respond(true)}>
              Accept
            </button>
            <button aria-label="Decline elimination" disabled={busy} onClick={() => respond(false)}>
              Decline
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
