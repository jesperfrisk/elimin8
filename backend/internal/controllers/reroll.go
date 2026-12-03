package controllers

import "net/http"

func (c *GameController) rerollPlayer(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if err := c.service.RerollPlayer(r.Context(), a, r.PathValue("player")); err != nil {
		gameError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (c *GameController) rerollAll(w http.ResponseWriter, r *http.Request) {
	a, _, ok := c.authorized(w, r)
	if !ok {
		return
	}
	if err := c.service.RerollAll(r.Context(), a); err != nil {
		gameError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
