package controllers

import (
	"net/http"
)

func (c *GameController) registerPlayers(mux *http.ServeMux) {
	mux.HandleFunc("DELETE /api/games/{id}/players/{player}", c.removePlayer)
	mux.HandleFunc("POST /api/games/{id}/players/{player}/eliminate", c.eliminatePlayer)
	mux.HandleFunc("POST /api/games/{id}/players/{player}/code", c.resetCode)
	mux.HandleFunc("POST /api/games/{id}/players/{player}/reroll", c.rerollPlayer)
	mux.HandleFunc("POST /api/games/{id}/reroll", c.rerollAll)
}

// removePlayer takes a player out of the game (organizer only). In the lobby it
// removes them completely; in an active game the player stays on the roster as
// "withdrawn" (hunter inherits, no kill). Both are 204; an ended game or a
// player who is already out is 409, and an unknown player is 404.
func (c *GameController) removePlayer(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if err := c.service.RemovePlayer(r.Context(), a, r.PathValue("player")); err != nil {
		gameError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// eliminatePlayer is the active-game sibling of removePlayer: same rules, but
// the player ends as "eliminated" (still no kill credited). 204 on success.
func (c *GameController) eliminatePlayer(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if err := c.service.EliminatePlayer(r.Context(), a, r.PathValue("player")); err != nil {
		gameError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (c *GameController) resetCode(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	issued, err := c.service.ResetCode(r.Context(), a, r.PathValue("player"))
	if err != nil {
		gameError(w, err)
		return
	}
	gameJSON(w, 200, issued)
}
