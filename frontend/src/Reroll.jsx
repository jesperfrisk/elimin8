import React, { useState } from "react";
import { request } from "./api";

// Organizer safety valve: reroll one living player's target and mission, or
// everyone's. The server decides what is possible (a 409 explains why, for
// example while a claim is pending) and the message is shown inline.

function isLiving(p) {
  return p.included && !p.eliminatedAt && p.status === "active";
}

// With no complete circle (team games with no safe circle) several hunters
// share a victim; a single reroll then changes nobody but the chosen player.
function sharesVictims(players) {
  const seen = new Set();
  for (const p of players.filter(isLiving)) {
    if (!p.victim) continue;
    if (seen.has(p.victim.id)) return true;
    seen.add(p.victim.id);
  }
  return false;
}

export function canReroll(game, p) {
  return game.status === "active" && isLiving(p);
}

export function useReroll({ game, access, action }) {
  const [error, setError] = useState("");
  const players = game.players || [];

  function send(path, confirmText) {
    if (!window.confirm(confirmText)) return;
    setError("");
    action(async () => {
      try {
        await request(path, { method: "POST", token: access.token });
      } catch (e) {
        setError(e.message || "The reroll could not be completed. Refresh the game and try again.");
      }
    });
  }

  function rerollPlayer(p) {
    const others = game.targetMode === "random" || sharesVictims(players) ? "" : "; a few other players get new targets";
    send(
      `/api/games/${game.id}/players/${p.id}/reroll`,
      `${p.name} gets a new target and mission${others}. Continue?`,
    );
  }

  function rerollAll() {
    send(`/api/games/${game.id}/reroll`, "Everyone gets a new target and mission. Continue?");
  }

  return { error, clearError: () => setError(""), rerollPlayer, rerollAll };
}

export function RerollError({ error, onDismiss }) {
  if (!error) return null;
  return (
    <div className="alert game-action-error" role="alert" data-testid="reroll-error">
      <p>{error}</p>
      <button className="text-button" onClick={onDismiss}>Dismiss</button>
    </div>
  );
}
