import { request } from "./api";

// Two-step join: step 1 (#/player) and step 2 (#/join/<CODE>, also the QR target)
// both ask the unauthenticated lookup whether a lobby code is valid and open. It
// returns only { name, joinable } for an open lobby, never an id or any players.

/** A lobby code as a person types it: any case, with spaces and dashes ignored. */
export const normalizeLobbyCode = (code) => String(code || "").trim().toUpperCase().replace(/[\s-]/g, "");

/** Resolve a lobby code to { name, joinable }. Throws the API error otherwise. */
export function lookupLobby(code, signal) {
  return request(`/api/join/${encodeURIComponent(normalizeLobbyCode(code))}`, { signal });
}

/**
 * What a failed lookup means, as { kind, message, returnLink }:
 *   notfound  unknown or invalid code        started / ended  the game is past the lobby
 *   busy      throttled (429)                offline          the server could not be reached
 *   error     anything else
 * returnLink is true when the person may well already be playing, so the page
 * offers the way back into their game.
 */
export function lookupProblem(error) {
  const status = error?.status;
  if (status === 409 && error.code === "game_ended")
    return { kind: "ended", message: "This game has ended.", returnLink: true };
  if (status === 409)
    return { kind: "started", message: "This game has already started, so it no longer takes new players.", returnLink: true };
  if (status === 404 || status === 400)
    return { kind: "notfound", message: "We couldn’t find a lobby with that code. Check it and try again.", returnLink: false };
  if (status === 429)
    return { kind: "busy", message: "Too many attempts. Wait a minute and try again.", returnLink: false };
  if (!status)
    return { kind: "offline", message: "We couldn’t reach the server. Check your connection and try again.", returnLink: false };
  return { kind: "error", message: "Something went wrong. Try again.", returnLink: false };
}
