import React from "react";
import { PlayerAvatar } from "./PlayerAvatar";

function PlayerTeam({ game }) {
  const team = game.me?.team;
  if (!team) return null;
  const mates = (team.members || []).filter(m => m.id !== game.me.id);
  return (
    <section className="panel" aria-label="Your team">
      <h2>Your team: {team.name}</h2>
      {mates.length ? (
        <ul className="team-mates">
          {mates.map(m => (
            <li key={m.id} className="roster-player">
              <PlayerAvatar id={m.id} name={m.name} photoUrl={m.photoUrl} />
              <span>{m.name}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted">You have no teammates.</p>}
    </section>
  );
}

export function Teams(props) {
  const { game, access } = props;
  // Only the organizer manages teams, in the Start game modal; players just see their own team.
  if (game.status === "ended" || access.role === "organizer") return null;
  return <PlayerTeam game={game} />;
}
