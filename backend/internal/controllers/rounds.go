package controllers

import (
	"net/http"

	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func (c *GameController) registerRounds(mux *http.ServeMux) {
	mux.HandleFunc("PUT /api/games/{id}/rounds", c.setRounds)
}

func (c *GameController) setRounds(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if a.PlayerID != "" {
		gameError(w, services.ErrForbidden)
		return
	}
	var in struct {
		Minutes           *int `json:"minutes"`
		ReshuffleTargets  bool `json:"reshuffleTargets"`
		ReshuffleMissions bool `json:"reshuffleMissions"`
		Roulette          bool `json:"roulette"`
	}
	if !decodeGame(w, r, &in) {
		return
	}
	if err := c.service.SetRounds(r.Context(), a, in.Minutes, in.ReshuffleTargets, in.ReshuffleMissions, in.Roulette); err != nil {
		gameError(w, err)
		return
	}
	gameJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
