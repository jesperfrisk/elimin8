// Pass Playwright's isolated `request` fixture, not page.request/context.request:
// joining issues a remember cookie and must not sign a browser into a fixture.
// Admissions and recovery codes stay in test memory; this helper writes no storage.
export async function selfJoin(request, invitationCode, name) {
  let response;
  try {
    response = await request.post("/api/join", {
      data: { invitationCode, name },
    });
  } catch {
    throw new Error(`Self-join setup for ${JSON.stringify(name)} could not reach /api/join`);
  }
  const data = await response.json().catch(() => null);
  if (response.status() !== 201) {
    throw new Error(
      `Self-join setup for ${JSON.stringify(name)} expected a new player (201), got ${response.status()}: ${data?.error || "no API error detail"}`,
    );
  }
  if (!data?.game?.me?.id || !data.token || !data.recoveryCode) {
    throw new Error(`Self-join setup for ${JSON.stringify(name)} returned an incomplete admission`);
  }
  const { recoveryCode, ...admission } = data;
  return { id: admission.game.me.id, name: admission.game.me.name, admission, recoveryCode };
}

// Sequential registration keeps fixture order stable and avoids rate-limit bursts.
export async function selfJoinPlayers(request, invitationCode, names) {
  const players = [];
  for (const name of names) {
    const player = await selfJoin(request, invitationCode, name);
    if (players.some(existing => existing.id === player.id)) {
      throw new Error(`Self-join setup for ${JSON.stringify(name)} reused a player identity`);
    }
    players.push(player);
  }
  return players;
}
