import React from "react";
import { PageHeading } from "./common";
import { SavedGames } from "./Home";
import { LoginForm } from "./LoginForm";
import { JoinGame } from "./JoinGame";

export function PlayerHome({ run, busy, admitted, saved, invitationCode = "" }) {
  return (
    <>
      <PageHeading
        eyebrow="Player entrance"
        title="Your place is waiting."
        text="Join with your lobby code and name, or return as the same player with your private code."
      />
      <JoinGame key={invitationCode} invitationCode={invitationCode} admitted={admitted} />
      <section className="panel narrow" aria-labelledby="code-recovery-heading">
        <h2 id="code-recovery-heading">Return with your private code</h2>
        <p>
          Already registered, lost your remembered sign-in, or given a private code by the organizer?
          Your private player code returns you to that same identity, even after the game starts or ends.
          A display name cannot recover a player.
        </p>
        <LoginForm role="player" run={run} busy={busy} admitted={admitted} />
      </section>
      <SavedGames role="player" saved={saved} />
    </>
  );
}