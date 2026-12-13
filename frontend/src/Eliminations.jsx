import React from "react";
import { request } from "./api";

export function Eliminations({ game, access, action, busy }) {
  const participants = game.participants || [];
  const claims = game.eliminations || [];
  const me = game.me;
  const outgoing = claims.find(c => c.status === "pending" && c.killerId === me?.id);
  const name = id => participants.find(p => p.id === id)?.name || "A player";
  const canReport = game.status === "active" && me?.included && !me.eliminatedAt && me.status !== "withdrawn" && !outgoing;
  const target = me?.victim;
  if (game.status === "lobby" || access.role !== "player") return null;
  return (
    <section className="panel eliminations" aria-label="Eliminations">
      {me?.eliminatedAt && <p role="status">You have been eliminated. Your victim and mission have been transferred.</p>}
      {game.winner && <p role="status"><strong>{game.winner.name}</strong> {game.winner.kind === "team" ? "is the winning team!" : "is the last player standing!"}</p>}
      {outgoing && <p role="status">Waiting for {name(outgoing.victimId)} to confirm your elimination report.</p>}
      {canReport && (
        <>
          <h2>Report an elimination</h2>
          <p>You can only report your assigned target. They must accept before any assignments change.</p>
          {target && <p>Report that you killed <strong>{target.name}</strong>?</p>}
          {game.huntPaused && <p className="muted" data-testid="report-paused">Reporting is paused during the Russian roulette.</p>}
          <button disabled={busy || !target || game.huntPaused} onClick={() => action(async () => {
            await request(`/api/games/${game.id}/eliminations`, {
              method: "POST", token: access.token, body: { victimId: target.id },
            });
          })}>Confirm elimination report</button>
        </>
      )}
      {claims.some(c => c.status !== "pending") && (
        <section className="elimination-history" aria-label="Your elimination reports">
          <h3>Your reports</h3>
          <ul>{claims.filter(c => c.status !== "pending").slice().reverse().map(c => (
            <li key={c.id}>{c.killerId === me?.id ? `Your report for ${name(c.victimId)}` : `${name(c.killerId)}'s report for you`}: {c.status}.</li>
          ))}</ul>
        </section>
      )}
    </section>
  );
}
