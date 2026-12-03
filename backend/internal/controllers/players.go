package controllers

import (
	"net/http"
)

func (c *GameController) registerPlayers(mux *http.ServeMux) {
	mux.HandleFunc("DELETE /api/games/{id}/players/{player}", c.removePlayer)
	mux.HandleFunc("POST /api/games/{id}/players/{player}/code", c.resetCode)
	mux.HandleFunc("POST /api/games/{id}/players/{player}/reroll", c.rerollPlayer)
	mux.HandleFunc("POST /api/games/{id}/reroll", c.rerollAll)
}

// removePlayer takes a player out of the game (organizer only). In the lobby it
// removes them completely (204); a started game is 409 until the in-game variant
// exists, and an unknown player is 404.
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
