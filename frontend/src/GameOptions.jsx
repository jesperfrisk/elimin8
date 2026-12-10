import React from "react";
import "./GameOptions.css";

// Optional game settings. The start modal shows them in a collapsed "Game
// options" section; the organizer's in-game controls reuse the same fields.

// ---- Targets (#174) ----

export function TargetFields({ value, onChange, disabled }) {
  const option = (mode, name, text) => (
    <label className="option-check">
      <input type="radio" name="target-mode" value={mode} checked={value === mode} disabled={disabled}
        onChange={() => onChange(mode)} />
      <span>{name} <span className="muted">{text}</span></span>
    </label>
  );
  return (
    <fieldset className="option" role="radiogroup">
      <legend>Targets</legend>
      {option("circle", "Circle:", "everyone hunts one player and is hunted by one player.")}
      {option("random", "Random:", "several players can hunt the same person, and some may not be hunted at all.")}
    </fieldset>
  );
}

// ---- Dark live board (#173) ----

export const MIN_ALIVE = 2; // the server's lowest threshold

// The editable form of the saved setting. Off by default; turning it on
// suggests half the players, rounded up.
export function blackoutDraft(saved, playerCount) {
  const threshold = saved?.aliveThreshold ?? null;
  return {
    enabled: threshold !== null,
    threshold: String(threshold ?? Math.max(MIN_ALIVE, Math.ceil(playerCount / 2))),
    style: saved?.style || "counts",
  };
}
export const blackoutBody = (draft) => ({
  aliveThreshold: draft.enabled ? Number(draft.threshold) : null,
  style: draft.style,
});
export function blackoutValid(draft) {
  const n = Number(draft.threshold);
  return !draft.enabled || (Number.isInteger(n) && n >= MIN_ALIVE);
}
export function blackoutChanged(draft, saved) {
  const next = blackoutBody(draft);
  return next.aliveThreshold !== (saved?.aliveThreshold ?? null) || next.style !== (saved?.style || "counts");
}

// aliveCount: players alive now (or joined, before the start).
// alwaysStyle: also offer the style while the automatic blackout is off, for
// an organizer who can darken the board by hand.
export function BlackoutFields({ draft, onChange, aliveCount, disabled, alwaysStyle = false }) {
  const set = (patch) => onChange({ ...draft, ...patch });
  const valid = blackoutValid(draft);
  const style = (value, text) => (
    <label className="option-check">
      <input type="radio" name="blackout-style" value={value} checked={draft.style === value} disabled={disabled}
        onChange={() => set({ style: value })} />
      {text}
    </label>
  );
  return (
    <fieldset className="option">
      <legend>Dark live board</legend>
      <label className="option-check">
        <input type="checkbox" checked={draft.enabled} disabled={disabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Darken the live board near the end
      </label>
      <p className="muted">Nobody but you can then see who is still alive, not even in their own phone.</p>
      {draft.enabled && (
        <>
          <label>
            When this many players are left
            <input type="number" min={MIN_ALIVE} value={draft.threshold} disabled={disabled}
              onChange={(e) => set({ threshold: e.target.value })} />
          </label>
          {!valid && <p className="error" role="alert">Choose {MIN_ALIVE} or more players.</p>}
          {valid && Number(draft.threshold) >= aliveCount && (
            <p className="muted">With {aliveCount} player{aliveCount === 1 ? "" : "s"}, the board goes dark right away.</p>
          )}
        </>
      )}
      {(draft.enabled || alwaysStyle) && (
        <div role="radiogroup" aria-label="What a dark board shows">
          {style("counts", "Show numbers only")}
          {style("black", "Completely dark")}
        </div>
      )}
    </fieldset>
  );
}

export function GameOptions({ children }) {
  return (
    <details className="game-options">
      <summary>Game options</summary>
      <div className="game-options-body">{children}</div>
    </details>
  );
}
