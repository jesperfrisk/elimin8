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

func TestRoundsRoutesAndViews(t *testing.T) {
	e := newJoinEnv(t, 0)
	ctx := context.Background()
	auth := func(tok string) map[string]string { return map[string]string{"Authorization": "Bearer " + tok} }
	path := "/api/games/" + e.id + "/rounds"
	valid := map[string]any{"minutes": 20, "reshuffleTargets": true, "reshuffleMissions": false}

	if w := e.do("PUT", path, valid, auth(e.owner)); w.Code != http.StatusOK {
		t.Fatalf("set in the lobby: %d %s", w.Code, w.Body)
	}
	w := e.do("GET", "/api/games/"+e.id, nil, auth(e.owner))
	if !strings.Contains(w.Body.String(), `"rounds":{"minutes":20,"reshuffleTargets":true,"reshuffleMissions":false,"roulette":false}`) || !strings.Contains(w.Body.String(), `"round":null`) {
		t.Fatalf("organizer view in the lobby: %s", w.Body)
	}

	// An active game with a running round, and a player.
	g, err := e.repo.Get(ctx, e.id)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	ends := now.Add(15 * time.Minute)
	g.Status, g.StartedAt = "active", &now
	g.Rounds.Number, g.Rounds.EndsAt = 3, &ends
	for i := 0; i < 3; i++ {
		g.Players = append(g.Players, models.Player{ID: fmt.Sprint(i), Name: fmt.Sprint("P", i), Included: true, JoinedAt: &now, Mission: "Hidden task", VictimID: fmt.Sprint((i + 1) % 3)})
	}
	e.repo.Games[g.ID] = g
	token := strings.Repeat("p", 48)
	if err := e.repo.PutAccess(ctx, models.Access{Hash: services.HashToken(token), GameID: e.id, PlayerID: "1", ExpiresAt: now.Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}

	for who, tok := range map[string]string{"organizer": e.owner, "player": token} {
		body := e.do("GET", "/api/games/"+e.id, nil, auth(tok)).Body.String()
		if !strings.Contains(body, `"round":{"number":3,"endsAt":"`) || !strings.Contains(body, `"remainingSeconds":`) {
			t.Fatalf("%s does not see the round: %s", who, body)
		}
		if (who == "player") == strings.Contains(body, `"rounds":`) {
			t.Fatalf("settings visible to the wrong role (%s): %s", who, body)
		}
	}
	board := e.do("GET", "/api/board/"+e.id, nil, nil).Body.String()
	if !strings.Contains(board, `"round":{"number":3,"endsAt":"`) || strings.Contains(board, "reshuffle") || strings.Contains(board, "Hidden task") {
		t.Fatalf("board: %s", board)
	}

	if w := e.do("PUT", path, valid, auth(token)); w.Code != http.StatusForbidden {
		t.Fatalf("as a player: %d", w.Code)
	}
	if w := e.do("PUT", path, valid, nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous: %d", w.Code)
	}
	for _, body := range []map[string]any{{"minutes": 0}, {"minutes": 241}, {"minutes": "x"}, {"minutes": 5, "extra": true}} {
		if w := e.do("PUT", path, body, auth(e.owner)); w.Code != http.StatusBadRequest {
			t.Fatalf("%v: %d", body, w.Code)
		}
	}
	if w := e.do("PUT", path, map[string]any{"minutes": nil}, auth(e.owner)); w.Code != http.StatusOK {
		t.Fatalf("turn off: %d %s", w.Code, w.Body)
	}
	if body := e.do("GET", "/api/games/"+e.id, nil, auth(e.owner)).Body.String(); !strings.Contains(body, `"round":null`) || !strings.Contains(body, `"rounds":{"minutes":null`) {
		t.Fatalf("after turning rounds off: %s", body)
	}
	if w := e.do("POST", "/api/games/"+e.id+"/end", nil, auth(e.owner)); w.Code != http.StatusOK {
		t.Fatalf("end the game: %d %s", w.Code, w.Body)
	}
	if w := e.do("PUT", path, valid, auth(e.owner)); w.Code != http.StatusConflict {
		t.Fatalf("after the game ended: %d", w.Code)
	}
}
