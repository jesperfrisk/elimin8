package controllers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
	"github.com/jesperfrisk/elimin8/backend/internal/testutil"
)

func teamResultGame(id, status string, team bool) *models.Game {
	now := time.Now().UTC()
	g := &models.Game{
		ID: id, InvitationCode: strings.ToUpper(id), Status: status, Revision: 1, StartedAt: &now,
		Players: []models.Player{
			{ID: "p0", Name: "Alice Ace", JoinedAt: &now, Included: true, ConfirmedKills: 2, TeamID: "t1"},
			{ID: "p1", Name: "Bob Bell", JoinedAt: &now, Included: true, EliminatedAt: &now, TeamID: "t2"},
			{ID: "p2", Name: "Cara Cole", JoinedAt: &now, Included: true, WithdrawnAt: &now, TeamID: "t2"},
		},
		Eliminations: []models.Elimination{{ID: "e1", KillerID: "p0", VictimID: "p1", Status: "accepted"}},
	}
	if team {
		g.Mode = models.ModeTeam
		g.Teams = []models.Team{{ID: "t1", Name: "Red"}, {ID: "t2", Name: "Blue"}}
	} else {
		for i := range g.Players {
			g.Players[i].TeamID = ""
		}
	}
	if status == "ended" {
		g.EndedAt, g.EndReason = &now, "timer"
		standings := []models.ResultStanding{{Kind: "player", ID: "p0", Name: "Alice Ace", Kills: 2}}
		winners := []models.ResultWinner{{Kind: "player", ID: "p0", Name: "Alice Ace"}}
		if team {
			standings = []models.ResultStanding{{Kind: "team", ID: "t2", Name: "Blue"}, {Kind: "team", ID: "t1", Name: "Red", Kills: 2}}
			winners = []models.ResultWinner{{Kind: "team", ID: "t1", Name: "Red"}}
		}
		g.Result = &models.GameResult{Reason: "timer", Winners: winners, Standings: standings}
	}
	return g
}

func TestResultTeamsOnlyForEndedTeamGames(t *testing.T) {
	ctx := context.Background()
	repo := testutil.NewMemory()
	mux := http.NewServeMux()
	NewGameController(services.NewGameService(repo)).Register(mux)
	tokens := map[string]string{}
	games := map[string]*models.Game{
		"lobby": teamResultGame("lobby", "lobby", true), "active": teamResultGame("active", "active", true),
		"ended": teamResultGame("ended", "ended", true), "indiv": teamResultGame("indiv", "ended", false),
	}
	for id, g := range games {
		if err := repo.Insert(ctx, g); err != nil {
			t.Fatal(err)
		}
		tokens[id] = ("org" + id + strings.Repeat("x", 48))[:48]
		err := repo.PutAccess(ctx, models.Access{Hash: services.HashToken(tokens[id]), GameID: id, ExpiresAt: time.Now().Add(time.Hour)})
		if err != nil {
			t.Fatal(err)
		}
	}
	get := func(id, path string) (int, string) {
		req := httptest.NewRequest("GET", "/api/games/"+id+path, nil)
		req.Header.Set("Authorization", "Bearer "+tokens[id])
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, req)
		return w.Code, w.Body.String()
	}

	// Lobby and active games: no membership, kills or fates in result or recap.
	for _, id := range []string{"lobby", "active"} {
		for _, path := range []string{"/result", "/recap"} {
			code, body := get(id, path)
			if code != http.StatusConflict {
				t.Fatalf("%s%s = %d, want 409", id, path, code)
			}
			for _, leak := range []string{"teams", "members", "fate", "eliminatedBy", "Bob Bell", "Alice Ace"} {
				if strings.Contains(body, leak) {
					t.Fatalf("%s%s leaks %q: %s", id, path, leak, body)
				}
			}
		}
	}

	// Ended team game: every team with its members, winners first.
	for _, path := range []string{"/result", "/recap"} {
		code, body := get("ended", path)
		if code != http.StatusOK {
			t.Fatalf("ended%s = %d: %s", path, code, body)
		}
		var res struct {
			Teams []struct {
				Name    string `json:"name"`
				Kills   int    `json:"kills"`
				Winner  bool   `json:"winner"`
				Members []struct {
					Name         string `json:"name"`
					Kills        int    `json:"kills"`
					Fate         string `json:"fate"`
					EliminatedBy *struct {
						Name string `json:"name"`
					} `json:"eliminatedBy"`
				} `json:"members"`
			} `json:"teams"`
		}
		if err := json.Unmarshal([]byte(body), &res); err != nil {
			t.Fatal(err)
		}
		if len(res.Teams) != 2 || res.Teams[0].Name != "Red" || !res.Teams[0].Winner || res.Teams[0].Kills != 2 || res.Teams[1].Winner {
			t.Fatalf("%s teams = %+v", path, res.Teams)
		}
		red, blue := res.Teams[0].Members, res.Teams[1].Members
		if len(blue) != 2 || blue[0].Name != "Bob Bell" || blue[0].Fate != "eliminated" || blue[0].EliminatedBy == nil || blue[0].EliminatedBy.Name != "Alice Ace" {
			t.Fatalf("%s blue = %+v", path, blue)
		}
		if blue[1].Fate != "withdrew" || blue[1].EliminatedBy != nil || red[0].Fate != "survived" || red[0].Kills != 2 {
			t.Fatalf("%s members = %+v / %+v", path, blue, red)
		}
	}

	// Individual games are unchanged: no teams key.
	for _, path := range []string{"/result", "/recap"} {
		if code, body := get("indiv", path); code != http.StatusOK || strings.Contains(body, "teams") || strings.Contains(body, "members") {
			t.Fatalf("individual%s = %d: %s", path, code, body)
		}
	}
}
