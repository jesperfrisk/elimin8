package controllers

import (
	"net/http"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func (c *GameController) registerBlackout(mux *http.ServeMux) {
	mux.HandleFunc("PUT /api/games/{id}/blackout", c.setBlackout)
	mux.HandleFunc("POST /api/games/{id}/blackout/state", c.setBoardDark)
}

func (c *GameController) setBlackout(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if a.PlayerID != "" {
		gameError(w, services.ErrForbidden)
		return
	}
	var in struct {
		AliveThreshold *int                 `json:"aliveThreshold"`
		Style          models.BlackoutStyle `json:"style"`
	}
	if !decodeGame(w, r, &in) {
		return
	}
	if err := c.service.SetBlackout(r.Context(), a, in.AliveThreshold, in.Style); err != nil {
		gameError(w, err)
		return
	}
	gameJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (c *GameController) setBoardDark(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if a.PlayerID != "" {
		gameError(w, services.ErrForbidden)
		return
	}
	var in struct {
		Dark *bool `json:"dark"`
	}
	if !decodeGame(w, r, &in) {
		return
	}
	if in.Dark == nil {
		gameError(w, services.ErrInvalid)
		return
	}
	if err := c.service.SetBoardDark(r.Context(), a, *in.Dark); err != nil {
		gameError(w, err)
		return
	}
	gameJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
