import React from "react";

// Shown to a player whose organizer removed them from the lobby. Their sign-in is
// already gone on the server, so there is nothing to retry: they can join again
// with the lobby code (they are not blocked).
export function RemovedNotice({ invitationCode }) {
  return (
    <section className="panel narrow removed-notice" role="alert" aria-labelledby="removed-heading">
      <h1 id="removed-heading">You were removed from this lobby</h1>
      <p>
        The organizer removed you from the lobby, so this game is no longer open on this device. You are not blocked:
        you can join again with the lobby code.
      </p>
      <div className="actions">
        <a className="button" href={invitationCode ? `#/join/${encodeURIComponent(invitationCode)}` : "#/player"}>
          Join again
        </a>
      </div>
    </section>
  );
}
