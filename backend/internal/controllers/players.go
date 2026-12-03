package controllers

import (
	"net/http"
)

func (c *GameController) registerPlayers(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/games/{id}/players/{player}/code", c.resetCode)
	mux.HandleFunc("POST /api/games/{id}/players/{player}/reroll", c.rerollPlayer)
	mux.HandleFunc("POST /api/games/{id}/reroll", c.rerollAll)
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
