import React, { useRef, useState } from "react";
import { PageHeading } from "./common";
import { lookupLobby, lookupProblem, normalizeLobbyCode } from "./lobbyLookup";
import "./join-game.css";

// Step 1 of joining (#/player): just the lobby code. Continue checks it against
// the lookup first, so a wrong code is rejected here, and only a valid, open lobby
// moves on to step 2 (#/join/<CODE>) for the name and photo.
export function PlayerHome() {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState(null);
  const locked = useRef(false);

  async function submit(event) {
    event.preventDefault();
    const normalized = normalizeLobbyCode(code);
    if (!normalized || locked.current) return;
    locked.current = true;
    setChecking(true);
    setProblem(null);
    try {
      await lookupLobby(normalized);
      location.hash = `/join/${normalized}`;
    } catch (failure) {
      setProblem(lookupProblem(failure));
    } finally {
      locked.current = false;
      setChecking(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Player entrance"
        title="Your place is waiting."
        text="Enter the lobby code your organizer shared with you."
      />
      <section className="panel narrow join-game" aria-labelledby="lobby-code-heading">
        <h2 id="lobby-code-heading">Join a game</h2>
        {problem && (
          <div className="alert" role="alert">
            <p>{problem.message}</p>
            {problem.returnLink && <a href="#/return">Already playing? Return to your game →</a>}
          </div>
        )}
        <form aria-label="Find your lobby" aria-busy={checking} onSubmit={submit}>
          <label>
            Lobby code
            <input
              name="invitationCode"
              className="code-input"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setProblem(null);
              }}
              required
              maxLength={32}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCD2345"
              disabled={checking}
            />
          </label>
          <button disabled={checking || !normalizeLobbyCode(code)}>{checking ? "Checking…" : "Continue"}</button>
        </form>
        <p className="muted join-return-link">
          <a href="#/return">Already playing? Return to a game →</a>
        </p>
      </section>
    </>
  );
}
