import React from "react";
import { PageHeading } from "./common";
import { LoginForm } from "./LoginForm";
import { SavedGames } from "./Home";

// #/return (#144): the one place for coming back to a game. The join pages stay
// about joining; this page holds the private-code form and the games this
// device (or this tab) can open again.
export function ReturnPage({ run, busy, admitted, saved }) {
  return (
    <>
      <PageHeading
        eyebrow="Return to a game"
        title="Welcome back."
        text="Return as the same player with your private code, or open a game this device remembers."
      />
      <section className="panel narrow" aria-labelledby="return-code-heading">
        <h2 id="return-code-heading">Return with your private code</h2>
        <p>
          Already registered, lost your remembered sign-in, or given a private code by the organizer?
          Your private player code returns you to that same identity, even after the game starts or ends.
          A display name cannot recover a player.
        </p>
        <LoginForm role="player" run={run} busy={busy} admitted={admitted} />
      </section>
      <SavedGames
        saved={saved}
        empty="No games are saved on this device yet. Open a game here after you have joined it, or return with your private code above."
      />
      <p className="muted">
        <a href="#/player">New here? Join a game with a lobby code →</a>
      </p>
    </>
  );
}
