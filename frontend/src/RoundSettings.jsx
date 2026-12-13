import React, { useState } from "react";
import { request } from "./api";
import { OrganizerRound } from "./RoundClock";
import "./RoundClock.css";

// Round settings (#176), shared by the start modal and the organizer's in-game
// panel. Rounds are one repeating clock for the whole game: at the end of every
// round the server ends the round by itself (nobody presses anything), cancels
// open elimination reports and, if chosen, runs Russian roulette (#178) and
// deals everybody new targets and/or missions. Off by default.

export const DEFAULT_ROUND_MINUTES = 20;
export const MIN_ROUND_MINUTES = 1; // the server's bounds
export const MAX_ROUND_MINUTES = 240;

// The editable form of the saved setting (game.rounds, organizer only).
// Turning rounds on suggests 20 minutes and shuffling targets.
export function roundsDraft(saved) {
  const on = saved?.minutes != null;
  return {
    enabled: on,
    minutes: String(on ? saved.minutes : DEFAULT_ROUND_MINUTES),
    targets: on ? Boolean(saved.reshuffleTargets) : true,
    missions: on ? Boolean(saved.reshuffleMissions) : false,
    roulette: on ? Boolean(saved.roulette) : false,
  };
}
export const roundsBody = (draft) => ({
  minutes: draft.enabled ? Number(draft.minutes) : null,
  reshuffleTargets: draft.targets,
  reshuffleMissions: draft.missions,
  roulette: draft.roulette,
});
export function roundsValid(draft) {
  const n = Number(draft.minutes);
  return !draft.enabled || (draft.minutes.trim() !== "" && Number.isInteger(n) && n >= MIN_ROUND_MINUTES && n <= MAX_ROUND_MINUTES);
}
// Whether saving would change anything. With rounds off the round-end choices
// do not matter, so they never count as a change.
export function roundsChanged(draft, saved) {
  const next = roundsBody(draft);
  if (next.minutes !== (saved?.minutes ?? null)) return true;
  return draft.enabled && (next.reshuffleTargets !== Boolean(saved?.reshuffleTargets) || next.reshuffleMissions !== Boolean(saved?.reshuffleMissions) || next.roulette !== Boolean(saved?.roulette));
}

// `inGame`: the settings of a running game, where a change waits for the next round.
export function RoundFields({ draft, onChange, disabled, inGame = false, running = false }) {
  const set = (patch) => onChange({ ...draft, ...patch });
  const valid = roundsValid(draft);
  return (
    <fieldset className="option round-options">
      <legend>Rounds</legend>
      <label className="option-check">
        <input type="checkbox" checked={draft.enabled} disabled={disabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Play in rounds
      </label>
      <p className="muted">
        A clock that repeats for the whole game. When it runs out, the next round starts by itself: nobody has to press
        anything, and every open elimination report is cancelled.
      </p>
      {draft.enabled && (
        <>
          <label>
            Minutes per round ({MIN_ROUND_MINUTES} to {MAX_ROUND_MINUTES})
            <input type="number" min={MIN_ROUND_MINUTES} max={MAX_ROUND_MINUTES} value={draft.minutes} disabled={disabled}
              onChange={(e) => set({ minutes: e.target.value })} />
          </label>
          {!valid && (
            <p className="error" role="alert">
              Choose a whole number of minutes from {MIN_ROUND_MINUTES} to {MAX_ROUND_MINUTES}.
            </p>
          )}
          <p className="muted">At the end of every round:</p>
          <label className="option-check">
            <input type="checkbox" checked={draft.targets} disabled={disabled} onChange={(e) => set({ targets: e.target.checked })} />
            Shuffle everyone’s targets
          </label>
          <label className="option-check">
            <input type="checkbox" checked={draft.missions} disabled={disabled} onChange={(e) => set({ missions: e.target.checked })} />
            Shuffle everyone’s missions
          </label>
          <label className="option-check">
            <input type="checkbox" checked={draft.roulette} disabled={disabled} onChange={(e) => set({ roulette: e.target.checked })} />
            Russian roulette
          </label>
          <p className="muted">
            Anyone without a confirmed elimination in the round has a 1 in 6 chance of dying, one at a time. The hunt
            pauses meanwhile.{inGame ? " Switching it off during a roulette applies from the next round." : ""}
          </p>
        </>
      )}
      {inGame && running && (
        <p className="muted" data-testid="round-change-note">
          A new length applies from the next round. What happens at the end of a round is read when the round ends, so a
          change to it counts for the round that is running.
        </p>
      )}
      {inGame && !running && draft.enabled && (
        <p className="muted" data-testid="round-change-note">Turning rounds on starts the first round right now.</p>
      )}
    </fieldset>
  );
}

function Settings({ game, access, action, busy }) {
  const saved = game.rounds;
  // During a roulette show the clock is off, but rounds are still on.
  const running = Boolean(game.round || game.huntPaused);
  const [draft, setDraft] = useState(() => roundsDraft(saved));
  const save = () => action(() => request(`/api/games/${game.id}/rounds`, { method: "PUT", token: access.token, body: roundsBody(draft) }));
  const turningOn = draft.enabled && !running;
  return (
    <details className="game-options" open={!running}>
      <summary>Round settings</summary>
      <div className="game-options-body">
        <RoundFields draft={draft} onChange={setDraft} disabled={busy} inGame running={running} />
        <div className="actions">
          <button disabled={busy || !roundsValid(draft) || !roundsChanged(draft, saved)} onClick={save}>
            {turningOn ? "Turn on rounds" : !draft.enabled && running ? "Turn off rounds" : "Save"}
          </button>
        </div>
      </div>
    </details>
  );
}

// The organizer's rounds panel during an active game: the round and its
// countdown, and the same settings as the start modal.
export function RoundControl({ game, access, action, busy }) {
  if (game.status !== "active" || !game.rounds) return null;
  const { minutes, reshuffleTargets, reshuffleMissions, roulette } = game.rounds;
  const round = game.round;
  return (
    <section className="panel round-control" aria-label="Rounds">
      <div className="section-heading">
        <div>
          <h2>{round ? "Rounds are running" : game.huntPaused ? "Russian roulette is on" : "Rounds are off"}</h2>
          <OrganizerRound round={round} />
          <p className="muted">
            {round
              ? `Every ${minutes} minute${minutes === 1 ? "" : "s"} a new round starts by itself. Changes apply from the next round.`
              : game.huntPaused
                ? "The hunt is paused. The next round starts when the roulette is over."
                : "Turn them on below: the first round starts right away."}
          </p>
        </div>
      </div>
      {/* Re-keyed so a saved change, here or in another tab, resets the form. */}
      <Settings key={`${minutes}-${reshuffleTargets}-${reshuffleMissions}-${roulette}-${round || game.huntPaused ? "on" : "off"}`} game={game} access={access} action={action} busy={busy} />
    </section>
  );
}
