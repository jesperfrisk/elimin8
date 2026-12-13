import React, { useState } from "react";
import { request } from "./api";
import { BlackoutFields, blackoutBody, blackoutChanged, blackoutDraft, blackoutValid } from "./GameOptions";

// The organizer's dark live board controls during an active game (#173): the
// manual switch, the current state, and the same settings as the start modal.

function Settings({ game, access, action, busy, aliveCount }) {
  const saved = game.blackout;
  const [draft, setDraft] = useState(() => blackoutDraft(saved, aliveCount));
  const save = () => action(() =>
    request(`/api/games/${game.id}/blackout`, { method: "PUT", token: access.token, body: blackoutBody(draft) }));
  return (
    <details className="game-options">
      <summary>Dark board settings</summary>
      <div className="game-options-body">
        <BlackoutFields draft={draft} onChange={setDraft} aliveCount={aliveCount} disabled={busy} alwaysStyle />
        <p className="muted">A new number takes over from the button: the board is dark or lit by that number from then on.</p>
        <div className="actions">
          <button disabled={busy || !blackoutValid(draft) || !blackoutChanged(draft, saved)} onClick={save}>Save</button>
        </div>
      </div>
    </details>
  );
}

export function BlackoutControl({ game, access, action, busy }) {
  const blackout = game.blackout;
  if (game.status !== "active" || !blackout) return null;
  const aliveCount = (game.players || []).filter((p) => p.included && p.status === "active").length;
  const toggle = () => action(() =>
    request(`/api/games/${game.id}/blackout/state`, { method: "POST", token: access.token, body: { dark: !blackout.dark } }));
  const { aliveThreshold: threshold } = blackout;
  return (
    <section className="panel blackout-control" aria-label="Live board">
      <div className="section-heading">
        <div>
          <h2>{blackout.dark ? "The live board is dark" : "The live board is lit"}</h2>
          <p className="muted">
            {blackout.dark
              ? "Only you can see who is alive."
              : "Everyone can see who is alive."}{" "}
            {threshold === null
              ? "It does not go dark by itself."
              : `Set to go dark at ${threshold} players left (${aliveCount} now).`}
          </p>
        </div>
        <div className="actions">
          <button className="secondary" disabled={busy} onClick={toggle}>
            {blackout.dark ? "Light board" : "Darken board"}
          </button>
        </div>
      </div>
      {/* Re-keyed so a saved change, here or in another tab, resets the form. */}
      <Settings key={`${threshold}-${blackout.style}`} game={game} access={access} action={action} busy={busy} aliveCount={aliveCount} />
    </section>
  );
}
