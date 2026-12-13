import React, { useEffect, useRef, useState } from "react";
import { request } from "./api";
import { LobbyMissions } from "./LobbyMissions";
import { gameActionError } from "./gameActionError";
import { CopyButton } from "./common";
import { PlayerAvatar } from "./PlayerAvatar";
import { RosterPhotoControls } from "./PhotoUpload";
import { StartGameModal } from "./StartGameModal";
import { LobbyInvite } from "./LobbyInvite";
import { BlackoutControl } from "./BlackoutControl";
import { RoundControl } from "./RoundSettings";
import { canReroll, RerollError, useReroll } from "./Reroll";

export function OrganizerView({ game, access, run, busy, action, refresh }) {
  const [issued, setIssued] = useState([]);
  const [transitionError, setTransitionError] = useState(null);
  const [starting, setStarting] = useState(false);
  const transitionErrorRef = useRef(null);
  useEffect(() => {
    if (transitionError) {
      transitionErrorRef.current?.focus({ preventScroll: true });
      transitionErrorRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [transitionError]);
  const reroll = useReroll({ game, access, action });
  const players = game.players || [];
  const lobby = game.status === "lobby";
  // Lobby: the player is removed completely and can join again with the lobby
  // code. Active game: Remove marks them as having left, Eliminate as
  // eliminated; either way their hunter takes over, no kill is counted, and
  // there is no undo. The server refuses both once the game has ended.
  function removePlayer(p) {
    const text = lobby
      ? `Remove ${p.name} from the lobby? They can join again with the lobby code.`
      : `Remove ${p.name} from the game? ${p.name} leaves the game; their hunter gets a new target and mission. No kill is counted. This cannot be undone.`;
    if (!window.confirm(text)) return;
    action(async () => {
      await request(`/api/games/${game.id}/players/${p.id}`, { method: "DELETE", token: access.token });
      setIssued((prev) => prev.filter((x) => x.id !== p.id));
    });
  }
  function eliminatePlayer(p) {
    if (!window.confirm(`Eliminate ${p.name}? ${p.name} leaves the game; their hunter gets a new target and mission. No kill is counted. This cannot be undone.`)) return;
    action(async () => {
      await request(`/api/games/${game.id}/players/${p.id}/eliminate`, { method: "POST", token: access.token });
    });
  }
  const canExit = (p) => (lobby || (game.status === "active" && p.included && p.status === "active" && !p.eliminatedAt));
  function transition(name) {
    if (!window.confirm("End this game? This cannot be undone.")) return;
    run(async () => {
      setTransitionError(null);
      try {
        await request(`/api/games/${game.id}/${name}`, {
          method: "POST",
          token: access.token,
        });
      } catch (e) {
        setTransitionError({ message: gameActionError(e, name), reenter: [401, 403, 404].includes(e.status) });
        return;
      }
      try {
        await refresh();
      } catch {
        setTransitionError({ message: `The game ${name === "start" ? "started" : "ended"}, but its latest state could not be loaded. Check your connection and refresh the game.` });
      }
    });
  }
  return (
    <>
      {lobby && <LobbyInvite invitationCode={game.invitationCode} gameName={game.name} />}
      <div className="section-heading">
        <div>
          <h2>Player roster</h2>
          <p className="muted">
            {lobby
              ? "Share the lobby QR, link or code. Players join with their own display name."
              : "The roster is closed. Only players who joined before the start participate."}
          </p>
          {lobby && game.joinedCount < 2 && <p className="muted">At least two players must join before the game can start.</p>}
        </div>
        <div className="actions">
          {lobby && (
            <button disabled={busy} onClick={() => setStarting(true)}>
              Start game →
            </button>
          )}
          {game.status === "active" && (
            <button className="secondary" disabled={busy} onClick={reroll.rerollAll}>
              Reroll all
            </button>
          )}
          {game.status !== "ended" && (
            <button
              className="danger secondary"
              disabled={busy}
              onClick={() => transition("end")}
            >
              End game
            </button>
          )}
        </div>
      </div>
      {lobby && starting && (
        <StartGameModal game={game} access={access} refresh={refresh} onClose={() => setStarting(false)} />
      )}
      {transitionError && (
        <div className="alert game-action-error" role="alert" tabIndex={-1} ref={transitionErrorRef}>
          <p>{transitionError.message}</p>
          <div className="actions">
            <button className="secondary compact" disabled={busy} onClick={() => run(async () => {
              try {
                await refresh();
                setTransitionError(null);
              } catch {
                setTransitionError({ message: "Could not refresh the game. Check your connection, or reopen the game with your organizer codes.", reenter: true });
              }
            })}>Refresh game</button>
            {transitionError.reenter && <a href="#/organizer">Open organizer desk</a>}
            <button className="text-button" onClick={() => setTransitionError(null)}>Dismiss</button>
          </div>
        </div>
      )}
      <RoundControl game={game} access={access} action={action} busy={busy} />
      <BlackoutControl game={game} access={access} action={action} busy={busy} />
      <RerollError error={reroll.error} onDismiss={reroll.clearError} />
      <div>
        <section className="panel roster" aria-label="Player roster">
          {!players.length ? (
            <div className="empty">
              <span>＋</span>
              <h3>An empty lobby. A fresh start.</h3>
              <p>Share the invitation above. Players appear here as they join.</p>
            </div>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Status</th>
                    {!lobby && <th>Mission</th>}
                    {!lobby && <th>Victim</th>}
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {players.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="roster-player">
                          <PlayerAvatar id={p.id} name={p.name} photoUrl={p.photoUrl} token={access.token} />
                          <strong>{p.name}</strong>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`player-status ${p.joinedAt ? "joined" : ""}`}
                        >
                          {lobby
                            ? p.joinedAt
                              ? "Joined"
                              : "Not joined"
                            : p.included
                              ? p.status === "withdrawn" ? "Withdrawn" : p.eliminatedAt ? "Eliminated" : "Active"
                              : "Not included"}
                        </span>
                      </td>
                      {!lobby && <td className="assigned-mission">{p.mission || "—"}</td>}
                      {!lobby && <td>{p.victim?.name || "—"}</td>}
                      <td>
                        {game.status !== "ended" &&
                          (lobby || p.included) && (
                            <div className="roster-actions">
                            <RosterPhotoControls game={game} access={access} player={p} action={action} busy={busy} />
                            {canReroll(game, p) && (
                              <button className="text-button" disabled={busy} onClick={() => reroll.rerollPlayer(p)}>
                                Reroll
                              </button>
                            )}
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Reset ${p.name}’s private code? Their old code and existing access will stop working.`,
                                  )
                                )
                                  action(async () => {
                                    const pcode = await request(
                                      `/api/games/${game.id}/players/${p.id}/code`,
                                      {
                                        method: "POST",
                                        token: access.token,
                                      },
                                    );
                                    setIssued((prev) => [
                                      pcode,
                                      ...prev.filter(
                                        (x) => x.id !== pcode.id,
                                      ),
                                    ]);
                                  });
                              }}
                            >
                              Reset code
                            </button>
                            {canExit(p) && (
                              <button
                                className="text-button danger"
                                disabled={busy}
                                aria-label={`Remove ${p.name}`}
                                onClick={() => removePlayer(p)}
                              >
                                Remove
                              </button>
                            )}
                            {!lobby && canExit(p) && (
                              <button
                                className="text-button danger"
                                disabled={busy}
                                aria-label={`Eliminate ${p.name}`}
                                onClick={() => eliminatePlayer(p)}
                              >
                                Eliminate
                              </button>
                            )}
                            </div>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <LobbyMissions game={game} access={access} action={action} busy={busy} />
      {!!issued.length && (
        <section className="secret-panel">
          <div className="section-heading">
            <div>
              <h2>New recovery codes</h2>
              <p>
                Shown here until you leave this page. Share each code only
                with its player. Lost codes can be reset.
              </p>
            </div>
          </div>
          <div className="issued-grid">
            {issued.map((p) => (
              <div className="issued-code" key={p.id}>
                <strong>{p.name}</strong>
                <code>{p.code}</code>
                <CopyButton
                  text={`Player: ${p.name}\nLobby: ${game.invitationCode}\nPrivate recovery code: ${p.code}`}
                  label="Copy recovery code"
                />
              </div>
            ))}
          </div>
          <button className="text-button" onClick={() => setIssued([])}>
            Hide recovery codes
          </button>
        </section>
      )}
    </>
  );
}
