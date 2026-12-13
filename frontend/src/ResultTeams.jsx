import React from "react";
import { PlayerAvatar } from "./PlayerAvatar";
import "./recap.css";

function fateText(member) {
  if (member.fate === "withdrew") return member.byOrganizer ? "Left the game" : "Withdrew";
  if (member.fate === "eliminated") {
    if (member.roulette) return "Russian roulette";
    if (member.byOrganizer) return "Eliminated by the organizer";
    return member.eliminatedBy?.name ? `Eliminated by ${member.eliminatedBy.name}` : "Eliminated";
  }
  return "Survivor";
}

// One card per team of an ended team game, in the server's order (winning team
// first). Rendered from `teams` of GET /api/games/{id}/result or of the recap;
// the server only sends it after the game has ended, so nothing is derived here.
export function ResultTeams({ teams }) {
  if (!teams?.length) return null;
  return (
    <section className="result-teams" aria-label="Teams" data-testid="result-teams">
      <h3>Teams</h3>
      <ul className="result-team-list">
        {teams.map((team) => (
          <li
            key={team.id}
            className={`result-team${team.winner ? " result-team-winner" : ""}`}
            data-testid="result-team"
          >
            <header>
              <strong className="result-team-name">{team.name}</strong>
              {team.winner && <span className="result-team-badge">Winner</span>}
              <span className="result-team-kills">
                {team.kills} confirmed {team.kills === 1 ? "kill" : "kills"}
              </span>
            </header>
            <ul className="result-team-members">
              {team.members.map((m) => (
                <li key={m.id} data-fate={m.fate}>
                  <PlayerAvatar id={m.id} name={m.name} photoUrl={m.photoUrl} className="result-team-avatar" />
                  <span className="result-member-name">{m.name}</span>
                  <span className="result-member-kills">
                    {m.kills} {m.kills === 1 ? "kill" : "kills"}
                  </span>
                  <span className={`result-member-fate result-fate-${m.fate}`}>{fateText(m)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
