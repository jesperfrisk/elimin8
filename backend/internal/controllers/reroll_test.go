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

func TestRerollRoutes(t *testing.T) {
	e := newJoinEnv(t, 0)
	ctx := context.Background()
	g, err := e.repo.Get(ctx, e.id)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	g.Status, g.StartedAt = "active", &now
	g.Missions = []models.LobbyMission{{ID: "m1", Text: "One", Enabled: true}, {ID: "m2", Text: "Two", Enabled: true}}
	for i := 0; i < 5; i++ {
		g.Players = append(g.Players, models.Player{ID: fmt.Sprint(i), Name: fmt.Sprint("P", i), Included: true, JoinedAt: &now, Mission: "One", VictimID: fmt.Sprint((i + 1) % 5)})
	}
	e.repo.Games[g.ID] = g
	token := strings.Repeat("p", 48)
	if err := e.repo.PutAccess(ctx, models.Access{Hash: services.HashToken(token), GameID: e.id, PlayerID: "1", ExpiresAt: now.Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}
	auth := func(tok string) map[string]string { return map[string]string{"Authorization": "Bearer " + tok} }
	one, all := "/api/games/"+e.id+"/players/0/reroll", "/api/games/"+e.id+"/reroll"

	for _, path := range []string{one, all} {
		if w := e.do("POST", path, nil, auth(token)); w.Code != http.StatusForbidden {
			t.Fatalf("%s as player: %d", path, w.Code)
		}
		if w := e.do("POST", path, nil, nil); w.Code != http.StatusUnauthorized {
			t.Fatalf("%s anonymous: %d", path, w.Code)
		}
	}
	if w := e.do("POST", one, nil, auth(e.owner)); w.Code != http.StatusNoContent {
		t.Fatalf("reroll one: %d %s", w.Code, w.Body.String())
	}
	if w := e.do("POST", all, nil, auth(e.owner)); w.Code != http.StatusNoContent {
		t.Fatalf("reroll all: %d %s", w.Code, w.Body.String())
	}
	g, _ = e.repo.Get(ctx, e.id)
	if _, err := e.svc.ReportElimination(ctx, models.Access{GameID: e.id, PlayerID: "1"}, g.Players[1].VictimID); err != nil {
		t.Fatal(err)
	}
	w := e.do("POST", all, nil, auth(e.owner))
	if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "Wait until") {
		t.Fatalf("pending claim: %d %s", w.Code, w.Body.String())
	}
	g, _ = e.repo.Get(ctx, e.id)
	g.Status = "ended"
	e.repo.Games[g.ID] = g
	if w := e.do("POST", one, nil, auth(e.owner)); w.Code != http.StatusConflict {
		t.Fatalf("ended game: %d", w.Code)
	}
}
