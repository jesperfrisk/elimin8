import React, { useEffect, useRef, useState } from "react";
import { request } from "./api";
import { gameActionError } from "./gameActionError";
import { PlayerAvatar } from "./PlayerAvatar";
import { BlackoutFields, GameOptions, TargetFields, blackoutBody, blackoutChanged, blackoutDraft, blackoutValid } from "./GameOptions";
import { RoundFields, roundsBody, roundsChanged, roundsDraft, roundsValid } from "./RoundSettings";
import "./StartGameModal.css";

// Reason a team-mode start would be refused for these draft teams, or "".
// Mirrors the server rules (the server stays authoritative): every joined
// player on a team, and at least two teams with players.
export function draftTeamBlocker(joined, teams) {
  const assigned = new Set(teams.flatMap(t => t.playerIds));
  const unassigned = joined.filter(p => !assigned.has(p.id));
  if (unassigned.length) {
    return `Assign every joined player to a team (${unassigned.length} unassigned: ${unassigned.map(p => p.name).join(", ")}).`;
  }
  const populated = teams.filter(t => joined.some(p => t.playerIds.includes(p.id)));
  if (populated.length < 2) return "Team games need at least two teams with players.";
  return "";
}

const copyTeams = teams => (teams || []).map(t => ({ ...t, playerIds: [...(t.playerIds || [])] }));

// The organizer's one place to choose how the game starts. Players never pick
// or create teams. Decision: closing the modal leaves whatever was already
// saved (mode, randomized teams) in place; nothing else changes.
export function StartGameModal({ game, access, refresh, onClose }) {
  const players = game.players || [];
  const joined = players.filter(p => p.joinedAt);
  const [kind, setKind] = useState(null); // null | "individual" | "team"
  const [phase, setPhase] = useState("setup"); // team flow: "setup" | "edit"
  const [how, setHow] = useState(""); // "random" | "manual"
  const [teamCount, setTeamCount] = useState("2");
  const [draft, setDraft] = useState([]);
  const [dirty, setDirty] = useState(false);
  const savedTargets = game.targetMode || "circle";
  const [targetMode, setTargetMode] = useState(savedTargets);
  const [blackout, setBlackout] = useState(() => blackoutDraft(game.blackout, joined.length));
  const [rounds, setRounds] = useState(() => roundsDraft(game.rounds));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const base = `/api/games/${game.id}`;

  useEffect(() => {
    dialog.current?.focus();
    const onKey = e => { if (e.key === "Escape" && !working) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, working]);

  // Run server work, show failures inside the modal, then resync the game.
  async function act(work, starting = false) {
    setWorking(true);
    setError("");
    try {
      await work();
      await refresh();
      return true;
    } catch (e) {
      setError(starting ? gameActionError(e, "start") : e.message);
      return false;
    } finally {
      setWorking(false);
    }
  }
  const call = (path, options) => request(`${base}${path}`, { ...options, token: access.token });
  const ensureMode = mode => (game.mode === mode ? null : call("/settings", { method: "PATCH", body: { mode } }));

  const count = Number(teamCount);
  const countValid = Number.isInteger(count) && count >= 2 && count <= joined.length;
  const edit = fn => { setDraft(fn); setDirty(true); };
  const teamOf = id => draft.findIndex(t => t.playerIds.includes(id));
  const unassign = id => edit(d => d.map(t => ({ ...t, playerIds: t.playerIds.filter(x => x !== id) })));
  const assign = (id, index) => edit(d => d.map((t, i) => ({
    ...t,
    playerIds: i === index ? [...t.playerIds.filter(x => x !== id), id] : t.playerIds.filter(x => x !== id),
  })));

  const chooseIndividual = () => { setKind("individual"); setError(""); };
  const chooseTeams = () => { setKind("team"); setPhase("setup"); setError(""); };
  const randomize = () => act(async () => {
    await ensureMode("team");
    const result = await call("/teams/randomize", { method: "POST", body: { teamCount: count } });
    setDraft(copyTeams(result.teams));
    setDirty(false);
    setHow("random");
    setPhase("edit");
  });
  const manual = () => act(async () => {
    await ensureMode("team");
    const existing = copyTeams(game.teams);
    setDraft(existing.length ? existing : Array.from({ length: count }, (_, i) => ({ name: `Team ${i + 1}`, playerIds: [] })));
    setDirty(!existing.length);
    setHow("manual");
    setPhase("edit");
  });

  const blocker = kind === "team" ? (phase === "edit" ? draftTeamBlocker(joined, draft) : "Set up the teams first.") : "";
  const tooFew = joined.length < 2;
  const canStart = !!kind && !working && !tooFew && !blocker && blackoutValid(blackout) && roundsValid(rounds);

  async function start() {
    const ok = await act(async () => {
      if (kind === "individual") {
        await ensureMode("individual");
      } else if (dirty) {
        await call("/teams", {
          method: "PUT",
          body: { teams: draft.map(({ id, name, playerIds }) => ({ ...(id ? { id } : {}), name, playerIds })) },
        });
      }
      // Options are saved first: if that fails the game does not start.
      if (targetMode !== savedTargets) {
        await call("/settings", { method: "PATCH", body: { targetMode } });
      }
      if (blackoutChanged(blackout, game.blackout)) {
        await call("/blackout", { method: "PUT", body: blackoutBody(blackout) });
      }
      if (roundsChanged(rounds, game.rounds)) {
        await call("/rounds", { method: "PUT", body: roundsBody(rounds) });
      }
      await call("/start", { method: "POST" });
    }, true);
    if (ok) onClose();
  }

  return (
    <div className="modal-backdrop">
      <div className="modal panel" role="dialog" aria-modal="true" aria-labelledby="start-modal-title" tabIndex={-1} ref={dialog}>
        <div className="modal-head">
          <h2 id="start-modal-title">Start game</h2>
          <button className="text-button" disabled={working} onClick={onClose}>Cancel</button>
        </div>

        <fieldset className="modal-choice">
          <legend>How will people play?</legend>
          <div className="actions">
            <button className={kind === "individual" ? "" : "secondary"} aria-pressed={kind === "individual"}
              disabled={working} onClick={chooseIndividual}>Individual</button>
            <button className={kind === "team" ? "" : "secondary"} aria-pressed={kind === "team"}
              disabled={working} onClick={chooseTeams}>Teams</button>
          </div>
        </fieldset>

        {kind === "individual" && (
          <p data-testid="start-summary">Start with {joined.length} player{joined.length === 1 ? "" : "s"}. Everyone plays on their own.</p>
        )}

        {kind === "team" && phase === "setup" && (
          <section aria-label="Team setup">
            <label>
              Number of teams
              <input type="number" min="2" max={Math.max(2, joined.length)} value={teamCount}
                onChange={e => setTeamCount(e.target.value)} />
            </label>
            <div className="actions">
              <button disabled={working || !countValid} onClick={randomize}>Randomize</button>
              <button className="secondary" disabled={working || !countValid} onClick={manual}>Assign manually</button>
            </div>
            {!countValid && <p className="muted">Choose between 2 and {Math.max(2, joined.length)} teams.</p>}
          </section>
        )}

        {kind === "team" && phase === "edit" && (
          <section aria-label="Team editor">
            <div className="actions">
              {how === "random" && (
                <button className="secondary" disabled={working || !countValid} onClick={randomize}>Reshuffle</button>
              )}
              <button className="secondary" disabled={working}
                onClick={() => edit(d => [...d, { name: `Team ${d.length + 1}`, playerIds: [] }])}>Add team</button>
              <button className="text-button" disabled={working} onClick={() => setPhase("setup")}>Change setup</button>
            </div>
            {draft.map((t, i) => (
              <fieldset key={t.id || `new-${i}`} className="modal-team">
                <legend>{t.name || "Unnamed team"}</legend>
                <label>
                  Team name
                  <input value={t.name} maxLength={60}
                    onChange={e => edit(d => d.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                </label>
                <p className="muted">
                  {t.playerIds.map(id => players.find(p => p.id === id)?.name).filter(Boolean).join(", ") || "No players yet"}
                </p>
                <button type="button" className="danger secondary compact" disabled={working}
                  onClick={() => edit(d => d.filter((_, j) => j !== i))}>Delete team</button>
              </fieldset>
            ))}
            <h3>Players</h3>
            <ul className="modal-players">
              {joined.map(p => (
                <li key={p.id} className="modal-player">
                  <PlayerAvatar id={p.id} name={p.name} photoUrl={p.photoUrl} token={access.token} />
                  <label>
                    {p.name}
                    <select value={teamOf(p.id)}
                      onChange={e => (e.target.value === "-1" ? unassign(p.id) : assign(p.id, Number(e.target.value)))}>
                      <option value="-1">Unassigned</option>
                      {draft.map((t, i) => <option key={t.id || `new-${i}`} value={i}>{t.name || "Unnamed team"}</option>)}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {kind === "team" && phase === "edit" && blocker && (
          <p className="muted" role="status" data-testid="team-blocker">{blocker}</p>
        )}

        <GameOptions>
          <TargetFields value={targetMode} onChange={setTargetMode} disabled={working} />
          <BlackoutFields draft={blackout} onChange={setBlackout} aliveCount={joined.length} disabled={working} />
          <RoundFields draft={rounds} onChange={setRounds} disabled={working} />
        </GameOptions>

        {game.invitedCount > game.joinedCount && (
          <p className="muted">{game.invitedCount - game.joinedCount} player(s) from an older lobby have not joined and will be excluded.</p>
        )}
        {tooFew && <p className="muted">At least two players must join before the game can start.</p>}
        {error && <p role="alert" className="error">{error}</p>}

        <div className="actions modal-foot">
          <button disabled={!canStart} onClick={start}>{working ? "Working…" : "Start"}</button>
          <button className="secondary" disabled={working} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
