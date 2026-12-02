// A player's game JSON, as text, with the one field that may name another
// team blanked out: me.victim.teamName, the hunter's own victim's team (#125,
// on purpose). Scan the result for team names; a name anywhere else is a leak.
// Mirrors TestTeamPrivacy in backend/internal/services/teams_test.go. Text that
// is not JSON is returned unchanged, so it is still scanned in full.
export function withoutOwnVictimTeam(body) {
  let data = body;
  if (typeof body === "string") {
    try {
      data = JSON.parse(body);
    } catch {
      return body;
    }
  }
  if (data?.me?.victim) {
    data = { ...data, me: { ...data.me, victim: { ...data.me.victim, teamName: undefined } } };
  }
  return JSON.stringify(data);
}
