import React, { useEffect, useRef, useState } from "react";
import { readAccess, request } from "./api";
import { exchangeSession, readRemembered, rememberGame } from "./rememberedGames";
import { CopyButton } from "./common";
import { uploadPhoto } from "./PhotoUpload";
import { shrinkPhoto, checkPhotoFile } from "./photoImage";
import "./join-game.css";

const normalized = (code) => code.trim().toUpperCase().replace(/[\s-]/g, "");

function joinMessage(error) {
  if (error.code === "name_taken") return "That name is already taken. Check the spelling of your first and last name. If this is your player, use your private code to return; a name cannot reclaim it.";
  if (error.code === "lobby_closed") return "This lobby is closed to new players. If you are already playing, return with your private player code.";
  if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error.status === 404) return "We couldn’t find that lobby any more. Go back and enter the lobby code again.";
  if (error.status === 400) return "Check that both first and last name are filled in, then try again.";
  if (!error.status || error.status >= 500) return "We could not confirm whether registration finished. Check your connection, then try opening this lobby again to resume. If your name is taken, use your saved recovery code or ask the organizer to reset it; do not register another name just to retry.";
  return error.message;
}

export function JoinGame({ invitationCode = "", gameName = "", admitted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [different, setDifferent] = useState("");
  const [lost, setLost] = useState("");
  const [issued, setIssued] = useState(null);
  const [photo, setPhoto] = useState(null); // { blob, previewUrl }: chosen, uploaded right after registration
  const [photoError, setPhotoError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const camera = useRef(null);
  const gallery = useRef(null);
  const locked = useRef(false);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.previewUrl); }, [photo]);
  const code = normalized(invitationCode);
  const remembered = readRemembered().find((entry) => normalized(entry.invitationCode) === code);
  const tab = readAccess().find((entry) => entry.role === "player" && normalized(entry.game.invitationCode) === code);
  // Who this device is already signed in as. Only a remembered game knows the player's
  // name; a tab-only entry (or one saved before names were kept) knows just the game.
  const known = remembered
    ? { gameId: remembered.gameId, gameName: remembered.name, playerName: remembered.playerName }
    : tab && { gameId: tab.game.id, gameName: tab.game.name, playerName: "" };
  const frozen = busy || !!issued; // after registering, the form is read-only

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
          setError("This device's remembered sign-in has ended. Use your private player code to return as the same player.");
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

  async function choosePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so picking the same file again still fires
    if (!file) return;
    setPhotoError("");
    const problem = checkPhotoFile(file);
    if (problem) {
      setPhotoError(problem);
      return;
    }
    setPreparing(true);
    try {
      const blob = await shrinkPhoto(file);
      setPhoto({ blob, previewUrl: URL.createObjectURL(blob) });
    } catch (failure) {
      setPhotoError(failure.message);
    } finally {
      setPreparing(false);
    }
  }

  const showFields = !(known && different !== code) || !!issued;

  return (
    <section className="panel narrow join-game" aria-labelledby="join-heading">
      <h1 id="join-heading" className="join-heading">Joining <strong>{gameName || "this game"}</strong></h1>
      {!issued && !(known && different !== code) && <p>Enter your first name and surname (together they must be unique in this game) and, if you like, a photo.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {lost === code && <p><a href="#/return">Return with your private code →</a></p>}
      <form aria-label="Join a game" aria-busy={busy} onSubmit={(event) => {
        event.preventDefault();
        if (issued) return;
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
              // The photo is optional and never undoes the registration: a failed
              // upload is reported next to the recovery code and retried in the lobby.
              let photoProblem = "";
              if (photo) {
                try {
                  await uploadPhoto(admission.game, admission.game.me.id, photo.blob, admission.token);
                } catch (uploadFailure) {
                  photoProblem = uploadFailure.message || "The photo did not upload.";
                }
              }
              setIssued({ recoveryCode, access: admission, invitationCode: code, photoProblem });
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
        {!showFields ? (
          <div className="join-remembered">
            <p>
              {known.playerName
                ? <>You’re already in as <strong>{known.playerName}</strong>.</>
                : <>You’re already in this lobby (<strong>{known.gameName || "this game"}</strong>).</>}
            </p>
            <div className="actions">
              <button type="button" onClick={resume} disabled={busy || lost === code}>{busy ? "Opening…" : "Continue to game"}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setDifferent(code); setError(""); }}>Register a different player</button>
            </div>
          </div>
        ) : (
          <>
            <label>First name
              <input name="firstName" required maxLength={79} autoComplete="given-name" disabled={frozen} />
            </label>
            <label>Last name
              <input name="lastName" required maxLength={79} autoComplete="family-name" disabled={frozen} />
            </label>
            <div className="join-photo" role="group" aria-label="Photo (optional)">
              <div className="join-photo-preview">
                {photo ? <img src={photo.previewUrl} alt="Preview of your photo" /> : <span aria-hidden="true">?</span>}
              </div>
              <div className="join-photo-actions">
                <strong>Photo (optional)</strong>
                <p className="muted">So your hunter can find you. Shown on the public game board.</p>
                {!issued && (
                  <div className="actions">
                    <button type="button" className="secondary compact" disabled={frozen || preparing} onClick={() => camera.current?.click()}>Take a photo</button>
                    <button type="button" className="secondary compact" disabled={frozen || preparing} onClick={() => gallery.current?.click()}>Choose a photo</button>
                    {photo && <button type="button" className="text-button" disabled={frozen} onClick={() => setPhoto(null)}>Remove photo</button>}
                  </div>
                )}
                {preparing && <p role="status">Preparing your photo…</p>}
                {photoError && <p className="photo-error" role="alert">{photoError}</p>}
                {issued?.photoProblem && <p className="photo-error" role="alert">Your photo did not upload ({issued.photoProblem}). You are still registered; add it from the lobby.</p>}
              </div>
              <input ref={camera} type="file" accept="image/*" capture="user" hidden onChange={choosePhoto} data-testid="join-photo-camera" />
              <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={choosePhoto} data-testid="join-photo-gallery" />
            </div>
            {known && !issued && <p className="muted">You are registering a separate player on this shared device. The remembered sign-in for this lobby will switch to the new player.</p>}
            {issued ? (
              <div className="join-recovery" role="group" aria-labelledby="recovery-heading">
                <h3 id="recovery-heading">Save your recovery code</h3>
                <p>{issued.incomplete ? "You are registered, but signing in did not finish." : "Your place is registered. This device will remember your game."} This private code is shown once. Save it somewhere safe to return if cookies are cleared or you use another browser.</p>
                <code className="join-recovery-code">{issued.recoveryCode}</code>
                <div className="actions">
                  <CopyButton text={`Lobby: ${issued.invitationCode}\nPrivate player recovery code: ${issued.recoveryCode}`} label="Copy recovery code" />
                  <button type="button" onClick={() => {
                    const access = issued.access;
                    if (access) {
                      setIssued(null);
                      admitted(access);
                    } else {
                      setIssued(null);
                      setLost(code);
                      setError("Use the private player code you just saved to return as the same player.");
                    }
                  }}>{issued.incomplete ? "I saved it; recover my player" : "Continue to game"}</button>
                </div>
              </div>
            ) : (
              <button disabled={busy || preparing}>{busy ? "Joining…" : "Join game"}</button>
            )}
          </>
        )}
      </form>
    </section>
  );
}
