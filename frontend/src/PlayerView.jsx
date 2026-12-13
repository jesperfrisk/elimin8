import React from "react";
import { Eliminations } from "./Eliminations";
import { EliminationNotice } from "./EliminationNotice";
import { PlayerAvatar } from "./PlayerAvatar";
import { RerollNotice } from "./RerollNotice";
import { formatRemaining, useCountdown } from "./Timer";
import { HuntRound } from "./RoundClock";
import { RouletteStatus, RouletteWarning } from "./RouletteStatus";

function HuntTimer({ game }) {
  const left = useCountdown(game.remainingSeconds, game.revision);
  return (
    <p className="countdown hunt-timer" role="timer" data-testid="countdown">
      {formatRemaining(left)}
    </p>
  );
}

// Active game, player still hunting: the victim is the hero, the mission sits
// right under it, and "Report an elimination" (in <Eliminations>) follows.
function HuntView({ game, access, action, busy }) {
  const victim = game.me.victim;
  return (
    <>
      <section className="panel hunt-header" aria-label="The game is on">
        <h2>The game is on</h2>
        <p className="hunt-game-name">{game.name}</p>
        {game.endsAt && <HuntTimer game={game} />}
        <HuntRound round={game.round} />
        <RouletteWarning game={game} />
      </section>
      <RouletteStatus game={game} />
      <RerollNotice game={game} />
      <section className="private-mission victim-hero" aria-label="Your victim">
        <h3>Your victim</h3>
        <PlayerAvatar key={victim.id} id={victim.id} name={victim.name} photoUrl={victim.photoUrl} className="hero-avatar" />
        <p className="victim-name">{victim.name}</p>
        {victim.teamName && <p className="victim-team">Team {victim.teamName}</p>}
      </section>
      {game.me.mission && (
        <section className="private-mission" aria-label="Your mission">
          <h3>Your mission</h3>
          <p>{game.me.mission}</p>
          <small>Keep this mission to yourself.</small>
        </section>
      )}
      <EliminationNotice game={game} />
      <Eliminations game={game} access={access} action={action} busy={busy} />
    </>
  );
}

export function PlayerView({ game, access, action, busy }) {
  const lobby = game.status === "lobby";
  const active = game.status === "active";
  if (active && game.me?.victim && !game.me.eliminatedAt && game.me.status !== "withdrawn") {
    return <HuntView game={game} access={access} action={action} busy={busy} />;
  }
  return (
    <>
      <section className="panel player-card">
        <div className="player-symbol">
          {lobby ? "◎" : active ? "↗" : "✓"}
        </div>
        <p className="eyebrow">{game.me?.name}, you’re in</p>
        <h2>
          {lobby
            ? "Your place in the lobby is confirmed."
            : game.me?.removedByOrganizer
              ? game.me.status === "withdrawn"
                ? "The organizer removed you from the game."
                : "The organizer eliminated you."
            : game.me?.status === "withdrawn"
              ? "You have withdrawn."
            : game.me?.eliminatedBy === "roulette"
              ? "Russian roulette eliminated you."
            : game.me?.eliminatedAt
              ? "You have been eliminated."
            : active
              ? "The game is on."
              : "This game has ended."}
        </h2>
        <p>
          {lobby
            ? "Your organizer will start the game when everyone is ready. This device remembers your place; save your private recovery code to return if cookies are cleared."
            : game.me?.removedByOrganizer
              ? "No kill was counted and your hunter has taken over your victim and mission. You can return here to see the game outcome."
            : game.me?.status === "withdrawn"
              ? "Your withdrawal is confirmed and your hunter has taken over your victim and mission. You can return here to see the game outcome."
            : game.me?.eliminatedBy === "roulette"
              ? "You had no kill in the round and the shot was live. No kill was counted. You can return here to see the game outcome."
            : game.me?.eliminatedAt
              ? "Your elimination is confirmed. You can return here to see the game outcome."
            : active
              ? "The game is underway. Keep your assignments secret."
              : "Thanks for being part of it. You can return to your games or join another lobby."}
        </p>
        {!lobby && game.me?.victim && (
          <section className="private-mission" aria-label="Your victim">
            <h3>Your victim</h3>
            <p>{game.me.victim.name}</p>
            <small>Complete your mission with this player.</small>
          </section>
        )}
        {!lobby && game.me?.mission && (
          <section className="private-mission" aria-label="Your mission">
            <h3>Your mission</h3>
            <p>{game.me.mission}</p>
            <small>Keep this mission to yourself.</small>
          </section>
        )}
        {lobby && (
          <p className="muted">
            This page updates automatically when your organizer starts or ends
            the game.
          </p>
        )}
      </section>
      <RouletteStatus game={game} />
      <EliminationNotice game={game} />
      <Eliminations game={game} access={access} action={action} busy={busy} />
    </>
  );
}
