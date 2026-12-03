import React, { useEffect, useRef, useState } from "react";
import { CopyButton } from "./common";
import "./RecoveryCodeModal.css";

// A player's one-time recovery code is kept here, per game, from joining until they
// confirm they saved it. sessionStorage only (this tab, gone when it closes): the
// plaintext code is never written to localStorage.
export const recoveryKey = (gameId) => `elimin8.recovery.${gameId}`;

const photoProblemKey = (gameId) => `${recoveryKey(gameId)}.photo`;

// `photoProblem` (a failed optional upload during joining) rides along so the modal
// can say so; it is cleared together with the code.
export function stashRecoveryCode(gameId, code, photoProblem = "") {
  sessionStorage.setItem(recoveryKey(gameId), code);
  if (photoProblem) sessionStorage.setItem(photoProblemKey(gameId), photoProblem);
}

function readStashed(gameId, key) {
  try {
    return sessionStorage.getItem(key(gameId)) || "";
  } catch {
    return "";
  }
}

// Shown over the lobby right after joining, and again on every reload, until the
// player taps "I've saved it". Deliberately not dismissible by the backdrop or Esc.
export function RecoveryCodeModal({ gameId, invitationCode }) {
  const [code, setCode] = useState(() => readStashed(gameId, recoveryKey));
  const [photoProblem] = useState(() => readStashed(gameId, photoProblemKey));
  const dialog = useRef(null);
  useEffect(() => {
    if (code) dialog.current?.focus();
  }, [code]);
  if (!code) return null;

  // Keep keyboard focus inside the dialog while it is open.
  function trapTab(event) {
    if (event.key !== "Tab") return;
    const items = dialog.current.querySelectorAll("button:not([disabled])");
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  function saved() {
    try {
      sessionStorage.removeItem(recoveryKey(gameId));
      sessionStorage.removeItem(photoProblemKey(gameId));
    } catch { /* nothing stored that we could remove */ }
    setCode("");
  }

  return (
    <div className="recovery-backdrop">
      <div className="recovery-modal panel" role="dialog" aria-modal="true" aria-labelledby="recovery-modal-title"
        tabIndex={-1} ref={dialog} onKeyDown={trapTab}>
        <h2 id="recovery-modal-title">Save your recovery code</h2>
        <p>You’re in the lobby. This private code is shown once. Save it somewhere safe to return to your game if cookies are cleared or you use another browser.</p>
        <code className="recovery-code">{code}</code>
        {photoProblem && <p className="recovery-photo-problem" role="alert">Your photo did not upload ({photoProblem}). You are still registered; add it from the lobby.</p>}
        <div className="actions">
          <CopyButton text={`Lobby: ${invitationCode}\nPrivate player recovery code: ${code}`} label="Copy" />
          <button type="button" onClick={saved}>I’ve saved it</button>
        </div>
      </div>
    </div>
  );
}
