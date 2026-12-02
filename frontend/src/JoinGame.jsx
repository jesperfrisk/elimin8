import React, { useRef, useState } from "react";
import { readAccess, request } from "./api";
import { exchangeSession, readRemembered, rememberGame } from "./rememberedGames";
import { CopyButton } from "./common";
import "./join-game.css";

const normalized = (code) => code.trim().toUpperCase().replace(/[\s-]/g, "");

function joinMessage(error) {
  if (error.code === "name_taken") return "That name is already taken. Check the spelling of your first and last name. If this is your player, use your private code to return; a name cannot reclaim it.";
  if (error.code === "lobby_closed") return "This lobby is closed to new players. You can still return with your private player code.";
  if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error.status === 404 || error.status === 400) return "Check the lobby code and that both first and last name are filled in, then try again.";
  if (!error.status || error.status >= 500) return "We could not confirm whether registration finished. Check your connection, then try opening this lobby again to resume. If your name is taken, use your saved recovery code or ask the organizer to reset it; do not register another name just to retry.";
  return error.message;
}

export function JoinGame({ invitationCode = "", admitted }) {
  const [invitation, setInvitation] = useState(invitationCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [different, setDifferent] = useState("");
  const [lost, setLost] = useState("");
  const [issued, setIssued] = useState(null);
  const locked = useRef(false);
  const code = normalized(invitation);
  const remembered = readRemembered().find((entry) => normalized(entry.invitationCode) === code);
  const tab = readAccess().find((entry) => entry.role === "player" && normalized(entry.game.invitationCode) === code);
  const known = remembered || (tab && { gameId: tab.game.id, name: tab.game.name });

  async function perform(work) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(joinMessage(failure));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function resume() {
    await perform(async () => {
      let proof;
      // The remember cookie is scoped to this session endpoint. /api/join
      // cannot see it, so exchange it before supplying optional bearer proof.
      try {
        proof = await exchangeSession(known.gameId);
      } catch (failure) {
        if (failure.status === 401) {
          setLost(code);
          setError("This device's remembered sign-in has ended. Use your private player code below to return as the same player.");
          return;
        }
        throw failure;
      }
      const access = await request("/api/join", {
        method: "POST", token: proof.token, body: { invitationCode: code },
      });
      admitted(access);
    });
  }

  if (issued) {
    return (
      <section className="panel narrow join-game" aria-labelledby="recovery-heading">
        <h2 id="recovery-heading">Save your recovery code</h2>
        <p>{issued.incomplete ? "You are registered, but signing in did not finish." : "Your place is registered. This device will remember your game."} This private code is shown once. Save it somewhere safe to return if cookies are cleared or you use another browser.</p>
        <code className="join-recovery-code">{issued.recoveryCode}</code>
        <div className="actions">
          <CopyButton text={`Lobby: ${issued.invitationCode}\nPrivate player recovery code: ${issued.recoveryCode}`} label="Copy recovery code" />
          <button type="button" onClick={() => {
            const access = issued.access;
            setIssued(null);
            if (access) admitted(access);
            else setError("Use the private player code you just saved in the recovery form below.");
          }}>{issued.incomplete ? "I saved it; recover my player" : "Continue to game"}</button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel narrow join-game" aria-labelledby="join-heading">
      <h2 id="join-heading">Join a game</h2>
      <p>Enter your lobby's shared code and enter your first name and surname. Together they must be unique in this game.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <form aria-label="Join a game" aria-busy={busy} onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const firstName = form.get("firstName"), lastName = form.get("lastName");
        perform(async () => {
          // Read metadata again at submission, before creating any identity.
          const entry = readRemembered().find((item) => normalized(item.invitationCode) === code);
          if (entry && different !== code) {
            setError("This lobby is remembered on this device. Continue to your game, or explicitly register a different player.");
            return;
          }
          try {
            const access = await request("/api/join", { method: "POST", body: { invitationCode: code, firstName, lastName } });
            const { recoveryCode, ...admission } = access;
            if (recoveryCode) {
              rememberGame(admission);
              setIssued({ recoveryCode, access: admission, invitationCode: code });
            } else admitted(admission);
          } catch (failure) {
            if (failure.code === "registration_incomplete" && failure.recoveryCode) {
              setIssued({ recoveryCode: failure.recoveryCode, invitationCode: code, incomplete: true });
              return;
            }
            throw failure;
          }
        });
      }}>
        <label>Lobby code
          <input name="invitationCode" className="code-input" value={invitation} onChange={(event) => { setInvitation(event.target.value); setError(""); }} required maxLength={32} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD2345" disabled={busy} />
        </label>
        {known && different !== code ? (
          <div className="join-remembered">
            <p>This device remembers <strong>{known.name}</strong>. Return as the same player before creating another place.</p>
            <div className="actions">
              <button type="button" onClick={resume} disabled={busy || lost === code}>{busy ? "Opening…" : "Continue to game"}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setDifferent(code); setError(""); }}>Register a different player</button>
            </div>
          </div>
        ) : (
          <>
            <label>First name
              <input name="firstName" required maxLength={79} autoComplete="given-name" disabled={busy} />
            </label>
            <label>Last name
              <input name="lastName" required maxLength={79} autoComplete="family-name" disabled={busy} />
            </label>
            {known && <p className="muted">You are registering a separate player on this shared device. The remembered sign-in for this lobby will switch to the new player.</p>}
            <button disabled={busy}>{busy ? "Joining…" : "Join game"}</button>
          </>
        )}
      </form>
    </section>
  );
}
