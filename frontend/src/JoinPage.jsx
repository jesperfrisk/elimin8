import React, { useEffect, useState } from "react";
import { JoinGame } from "./JoinGame";
import { lookupLobby, lookupProblem, normalizeLobbyCode } from "./lobbyLookup";
import "./join-game.css";

// Step 2 of joining (#/join/<CODE>, also what a scanned QR opens): ask the same
// lookup, then show "Joining <game>" with the name, surname and optional photo.
// A bad or stale code explains itself with a way back to step 1; a game that has
// started points returning players to the return page.
export function JoinPage({ code, admitted }) {
  const normalized = normalizeLobbyCode(code);
  const [lobby, setLobby] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLobby({ status: "loading" });
    lookupLobby(normalized, controller.signal)
      .then((found) => setLobby({ status: "ready", name: found.name }))
      .catch((failure) => {
        if (!controller.signal.aborted) setLobby({ status: "problem", problem: lookupProblem(failure) });
      });
    return () => controller.abort();
  }, [normalized, attempt]);

  if (lobby.status === "loading") {
    return (
      <section className="panel narrow join-game" aria-live="polite">
        <h1>Opening the lobby…</h1>
        <p role="status">Checking the lobby code.</p>
      </section>
    );
  }
  if (lobby.status === "problem") {
    const { problem } = lobby;
    const retry = problem.kind === "busy" || problem.kind === "offline" || problem.kind === "error";
    return (
      <section className="panel narrow join-game" aria-labelledby="join-problem-heading">
        <h1 id="join-problem-heading">Can’t open this lobby</h1>
        <p role="alert">{problem.message}</p>
        <div className="actions">
          {retry && <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
          {problem.returnLink && (
            <a className="button" href="#/return">
              Already playing? Return to your game →
            </a>
          )}
          <a className={retry || problem.returnLink ? "button secondary" : "button"} href="#/player">
            ← Enter a different lobby code
          </a>
        </div>
      </section>
    );
  }
  return <JoinGame invitationCode={normalized} gameName={lobby.name} admitted={admitted} />;
}
