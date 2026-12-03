import React, { useState } from "react";
import { useGame } from "./useGame";
import { CopyButton, formatDate } from "./common";
import { OrganizerView } from "./OrganizerView";
import { PlayerView } from "./PlayerView";
import { PanelSlot, lobbyPanels, inGamePanels, gameOverPanels, huntPanels, teamPanels, boardPanels, mePanels } from "./slots";
import { GameMenu, GAME_SECTIONS, useGameSection } from "./GameMenu";
import { ConfirmEliminationBanner } from "./ConfirmEliminationBanner";
import { RecoveryCodeModal } from "./RecoveryCodeModal";

export function GamePage({ access, run, busy, secret, hideSecret, onForget, onRenew, onLost, onRemoved }) {
  const { game, connection, error, refresh } = useGame(access, { onRenew, onLost, onRemoved });
  const organizer = access.role === "organizer";
  const [signOutError, setSignOutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  // Players sign out for real (the server revokes the remembered sign-in first); organizers just forget this tab.
  async function forget() {
    setSignOutError("");
    setSigningOut(true);
    const problem = await onForget();
    setSigningOut(false);
    if (problem) setSignOutError(problem);
  }
  const lobby = game.status === "lobby";
  const active = game.status === "active";
  // Hunting players get a focused screen: no stats or TV link. Players never see the
  // invitation code on any screen (#150); only the organizer does.
  const hunting = !organizer && active && Boolean(game.me?.victim);
  const action = (work) =>
    run(async () => {
      await work();
      await refresh();
    });
  // Active-game players get a hamburger menu (Hunt / Team / Board / Me); the Team
  // section only exists in team games. The organizer view has no menu.
  const menu = !organizer && active;
  const sections = GAME_SECTIONS.filter(s => s.id !== "team" || game.me?.team);
  const [section, selectSection] = useGameSection(access.game?.id || game.id, sections);
  const panelProps = { game, access, action, busy };
  const overview = (
    <>
      <div className={organizer ? "stats" : "stats stats-two"}>
        <div>
          <span>{lobby ? "Joined the lobby" : "Game participants"}</span>
          <strong>
            {lobby ? game.joinedCount : game.participantCount}
          </strong>
        </div>
        {organizer && (
          <div>
            <span>Game invitation code</span>
            <div className="invitation">
              <code>{game.invitationCode}</code>
              <CopyButton text={game.invitationCode} />
            </div>
          </div>
        )}
        <div>
          <span>
            {lobby ? "Ready when you are" : active ? "Started" : "Ended"}
          </span>
          <strong className="stat-text">
            {lobby
              ? "Waiting in the lobby"
              : formatDate(active ? game.startedAt : game.endedAt)}
          </strong>
        </div>
      </div>
      <div className="board-link">
        <span>Show this game on a TV:</span>
        <a href={`#/board/${game.id}`} target="_blank" rel="noreferrer">Open the live board ↗</a>
        <CopyButton text={`${location.origin}/#/board/${game.id}`} label="Copy board link" />
      </div>
    </>
  );
  if (!game.createdAt) {
    return (
      <section className="panel" aria-live="polite">
        <h1>Opening your game…</h1>
        <p>{error || "Loading the latest game state."}</p>
        {error && <a href={`#/${access.role}`}>Enter your code again</a>}
      </section>
    );
  }
  return (
    <>
      {/* A pending "were you eliminated?" claim is pinned to the top of every screen. */}
      <ConfirmEliminationBanner {...panelProps} />
      {/* A just-joined player's one-time recovery code, until they confirm they saved it. */}
      {!organizer && <RecoveryCodeModal gameId={access.game?.id || game.id} />}
      <div className="breadcrumbs">
        <a href={`#/${access.role}`}>
          ← {organizer ? "Organizer desk" : "Your games"}
        </a>
        <button className="text-button" disabled={signingOut} onClick={forget}>
          {organizer ? "Forget access in this tab" : signingOut ? "Signing out…" : "Sign out of this game"}
        </button>
      </div>
      {signOutError && (
        <div className="alert" role="alert">
          {signOutError}
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}{" "}
          <button className="secondary compact" onClick={() => run(refresh)}>
            Reconnect
          </button>
          <a href={`#/${access.role}`}>Enter your code again</a>
        </div>
      )}
      <div className="game-heading">
        <div>
          <p className="eyebrow">
            {organizer
              ? "Organizer desk"
              : `Playing as ${game.me?.name || "player"}`}
          </p>
          <h1>{game.name}</h1>
          {game.description && (
            <p className="description">{game.description}</p>
          )}
        </div>
        <div className="game-signals">
          <span className={`badge ${game.status}`}>
            {lobby ? "Lobby open" : active ? "Game active" : "Game ended"}
          </span>
          <span className="connection" role="status">
            <i
              className={
                connection === "Live updates connected" ? "online" : ""
              }
            />
            {connection}
          </span>
        </div>
      </div>
      {secret && (
        <section className="secret-panel">
          <h2>Save your organizer management code</h2>
          <p>
            This code is shown once. Keep it private—you’ll need it to manage
            the game from another browser.
          </p>
          <code className="management-code">{secret}</code>
          <div className="actions">
            <CopyButton
              text={`Game: ${game.invitationCode}\nOrganizer management code: ${secret}`}
              label="Copy organizer credentials"
            />
            <button className="text-button" onClick={hideSecret}>
              I’ve saved it · hide
            </button>
          </div>
        </section>
      )}
      {!hunting && !menu && overview}
      {organizer ? (
        <OrganizerView
          game={game}
          access={access}
          run={run}
          busy={busy}
          action={action}
          refresh={refresh}
        />
      ) : menu ? (
        <>
          <GameMenu sections={sections} current={section} onSelect={selectSection} />
          <div className="game-section" data-section={section}>
            {section === "hunt" && (
              <>
                {!hunting && overview}
                <PlayerView game={game} access={access} action={action} busy={busy} />
                <PanelSlot panels={huntPanels} {...panelProps} />
              </>
            )}
            {section === "team" && <PanelSlot panels={teamPanels} {...panelProps} />}
            {section === "board" && <PanelSlot panels={boardPanels} {...panelProps} />}
            {section === "me" && <PanelSlot panels={mePanels} {...panelProps} />}
          </div>
        </>
      ) : (
        <PlayerView game={game} access={access} action={action} busy={busy} />
      )}
      {!menu && (
        <PanelSlot
          panels={lobby ? lobbyPanels : active ? inGamePanels : gameOverPanels}
          {...panelProps}
        />
      )}
    </>
  );
}
