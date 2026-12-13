package controllers

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func TestBlackoutRoutes(t *testing.T) {
	e := newJoinEnv(t, 0)
	ctx := context.Background()
	auth := func(tok string) map[string]string { return map[string]string{"Authorization": "Bearer " + tok} }
	settings, state := "/api/games/"+e.id+"/blackout", "/api/games/"+e.id+"/blackout/state"
	valid := map[string]any{"aliveThreshold": 3, "style": "black"}

	if w := e.do("PUT", settings, valid, auth(e.owner)); w.Code != http.StatusOK {
		t.Fatalf("set in the lobby: %d %s", w.Code, w.Body)
	}
	if w := e.do("POST", state, map[string]any{"dark": true}, auth(e.owner)); w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "while the game is active") {
		t.Fatalf("manual in the lobby: %d %s", w.Code, w.Body)
	}

	g, err := e.repo.Get(ctx, e.id)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	g.Status, g.StartedAt = "active", &now
	for i := 0; i < 3; i++ {
		g.Players = append(g.Players, models.Player{ID: fmt.Sprint(i), Name: fmt.Sprint("P", i), Included: true, JoinedAt: &now, VictimID: fmt.Sprint((i + 1) % 3)})
	}
	e.repo.Games[g.ID] = g
	token := strings.Repeat("p", 48)
	if err := e.repo.PutAccess(ctx, models.Access{Hash: services.HashToken(token), GameID: e.id, PlayerID: "1", ExpiresAt: now.Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}

	for name, call := range map[string]struct {
		method, path string
		body         any
	}{"settings": {"PUT", settings, valid}, "state": {"POST", state, map[string]any{"dark": false}}} {
		if w := e.do(call.method, call.path, call.body, auth(token)); w.Code != http.StatusForbidden {
			t.Fatalf("%s as player: %d", name, w.Code)
		}
		if w := e.do(call.method, call.path, call.body, nil); w.Code != http.StatusUnauthorized {
			t.Fatalf("%s anonymous: %d", name, w.Code)
		}
	}
	for _, body := range []map[string]any{{"aliveThreshold": 1, "style": "black"}, {"aliveThreshold": 3, "style": "x"}, {"aliveThreshold": 3}} {
		if w := e.do("PUT", settings, body, auth(e.owner)); w.Code != http.StatusBadRequest {
			t.Fatalf("%v: %d", body, w.Code)
		}
	}
	if w := e.do("POST", state, map[string]any{}, auth(e.owner)); w.Code != http.StatusBadRequest {
		t.Fatalf("missing dark: %d", w.Code)
	}

	// Three alive, threshold three: dark, all the way out to the responses.
	if w := e.do("GET", "/api/board/"+e.id, nil, nil); !strings.Contains(w.Body.String(), `"dark":"black"`) || strings.Contains(w.Body.String(), "P0") || strings.Contains(w.Body.String(), "Count") {
		t.Fatalf("dark board: %s", w.Body)
	}
	if w := e.do("GET", "/api/games/"+e.id, nil, auth(token)); !strings.Contains(w.Body.String(), `"boardDark":true`) || strings.Contains(w.Body.String(), "aliveThreshold") {
		t.Fatalf("player view: %s", w.Body)
	}
	if w := e.do("GET", "/api/games/"+e.id, nil, auth(e.owner)); !strings.Contains(w.Body.String(), `"blackout":{"aliveThreshold":3,"style":"black","dark":true}`) || strings.Contains(w.Body.String(), "boardDark") {
		t.Fatalf("organizer view: %s", w.Body)
	}
	if w := e.do("POST", state, map[string]any{"dark": false}, auth(e.owner)); w.Code != http.StatusOK {
		t.Fatalf("light: %d %s", w.Code, w.Body)
	}
	if w := e.do("GET", "/api/board/"+e.id, nil, nil); !strings.Contains(w.Body.String(), `"dark":null`) || !strings.Contains(w.Body.String(), "P0") {
		t.Fatalf("lit board: %s", w.Body)
	}
	if w := e.do("PUT", settings, map[string]any{"aliveThreshold": nil, "style": "counts"}, auth(e.owner)); w.Code != http.StatusOK {
		t.Fatalf("turn off: %d %s", w.Code, w.Body)
	}
}
