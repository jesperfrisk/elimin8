import React from "react";
import { Tile } from "./BoardTile";
import "./team-panel.css";

// The player's own team, shown the way the live board shows players: photo or
// initials, name and live status. Only present once the game has started (the
// server omits me.team in the lobby).
function PlayerTeam({ game }) {
  const team = game.me?.team;
  if (!team) return null;
  const members = team.members || [];
  return (
    <section className="panel" aria-label="Your team">
      <h2>Your team: {team.name}</h2>
      <ul className="team-tiles" aria-label="Team members">
        {members.map(m => (
          <Tile key={m.id} player={m} you={m.id === game.me.id} ended={game.status === "ended"} />
        ))}
      </ul>
      {members.length < 2 && <p className="muted">You have no teammates.</p>}
    </section>
  );
}

export function Teams(props) {
  const { game, access } = props;
  // Only the organizer manages teams, in the Start game modal; players just see their own team.
  if (game.status === "ended" || access.role === "organizer") return null;
  return <PlayerTeam game={game} />;
}
