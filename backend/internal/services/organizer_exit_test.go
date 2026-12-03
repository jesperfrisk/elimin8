package services_test

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

// exit runs the organizer action: "remove" or "eliminate".
func exit(s *services.GameService, action, id string) error {
	if action == "remove" {
		return s.RemovePlayer(context.Background(), rerollOrganizer, id)
	}
	return s.EliminatePlayer(context.Background(), rerollOrganizer, id)
}

func player(g *models.Game, id string) models.Player {
	for _, p := range g.Players {
		if p.ID == id {
			return p
		}
	}
	return models.Player{}
}

func assertNoKills(t *testing.T, g *models.Game) {
	t.Helper()
	for _, p := range g.Players {
		if p.ConfirmedKills != 0 {
			t.Fatalf("%s was credited a kill", p.ID)
		}
	}
	for _, c := range g.Eliminations {
		if c.Status == "accepted" {
			t.Fatalf("an accepted claim appeared: %+v", c)
		}
	}
}

func TestOrganizerRemoveAndEliminateTransferLikeAWithdrawalWithoutAKill(t *testing.T) {
	for _, tc := range []struct{ action, status string }{{"remove", "withdrawn"}, {"eliminate", "eliminated"}} {
		t.Run(tc.action, func(t *testing.T) {
			s, repo := rerollGame(t, 5, nil) // 0->1->2->3->4->0
			before := load(t, repo)
			if err := exit(s, tc.action, "2"); err != nil {
				t.Fatal(err)
			}
			g := load(t, repo)
			if got := services.PlayerStatus(player(g, "2")); got != tc.status {
				t.Fatalf("status %s, want %s", got, tc.status)
			}
			x := player(g, "2")
			if !x.RemovedByOrganizer || x.VictimID != "" || x.Mission != "" {
				t.Fatalf("leaver not marked or cleared: %+v", x)
			}
			if h := player(g, "1"); h.VictimID != "3" || h.Mission != before.Players[2].Mission {
				t.Fatalf("hunter did not inherit: %+v", h)
			}
			assertOneCycle(t, g, false)
			assertNoKills(t, g)
			if marks := changedMarkers(g); len(marks) != 1 || !marks["1"] {
				t.Fatalf("only the hunter gets the changed-assignment notice: %v", marks)
			}
			if err := exit(s, tc.action, "2"); !errors.Is(err, services.ErrNotPlaying) {
				t.Fatalf("second action: %v, want ErrNotPlaying", err)
			}
		})
	}
}

func TestOrganizerExitDownToOneSurvivorEndsTheGame(t *testing.T) {
	s, repo := rerollGame(t, 3, nil)
	if err := exit(s, "remove", "0"); err != nil {
		t.Fatal(err)
	}
	if load(t, repo).Status != "active" {
		t.Fatal("game ended with two players left")
	}
	if err := exit(s, "eliminate", "1"); err != nil {
		t.Fatal(err)
	}
	g := load(t, repo)
	if g.Status != "ended" || g.WinnerKind != "player" || g.WinnerID != "2" {
		t.Fatalf("status %s winner %s/%s", g.Status, g.WinnerKind, g.WinnerID)
	}
	if marks := changedMarkers(g); len(marks) != 1 || !marks["2"] { // only the first step's hunter
		t.Fatalf("the ending step added notices: %v", marks)
	}
	assertNoKills(t, g)
	for _, action := range []string{"remove", "eliminate"} {
		if err := exit(s, action, "2"); !errors.Is(err, services.ErrConflict) && !errors.Is(err, services.ErrNotActive) {
			t.Fatalf("%s after the end: %v", action, err)
		}
	}
}

func TestOrganizerExitTeamCircleStaysTeamSafeAndTheLastTeamWins(t *testing.T) {
	// a b c a b c a b c: three teams of three, a team-safe circle.
	s, repo := rerollGame(t, 9, []string{"a", "b", "c", "a", "b", "c", "a", "b", "c"})
	if err := exit(s, "remove", "2"); err != nil {
		t.Fatal(err)
	}
	g := load(t, repo)
	assertOneCycle(t, g, true)
	assertNoKills(t, g)
	// Take every other team out: team a wins with three players left.
	for _, id := range []string{"1", "4", "7", "5", "8"} {
		if load(t, repo).Status != "active" {
			t.Fatalf("game ended before %s was taken out", id)
		}
		if err := exit(s, "eliminate", id); err != nil {
			t.Fatal(err)
		}
	}
	g = load(t, repo)
	if g.Status != "ended" || g.WinnerKind != "team" || g.WinnerID != "a" {
		t.Fatalf("status %s winner %s/%s, want team a", g.Status, g.WinnerKind, g.WinnerID)
	}
}

func TestOrganizerExitDropsPendingClaimsAndRequestsWithoutAKill(t *testing.T) {
	s, repo := rerollGame(t, 5, nil)
	g := load(t, repo)
	now := time.Now().UTC()
	g.Eliminations = []models.Elimination{
		{ID: "e1", KillerID: "1", VictimID: "2", Status: "pending", CreatedAt: now}, // leaver is the victim
		{ID: "e2", KillerID: "2", VictimID: "3", Status: "pending", CreatedAt: now}, // leaver is the killer
		{ID: "e3", KillerID: "4", VictimID: "0", Status: "pending", CreatedAt: now}, // unrelated
	}
	g.Withdrawals = []models.Withdrawal{
		{PlayerID: "2", ExpiresAt: now.Add(time.Minute)}, {PlayerID: "4", ExpiresAt: now.Add(time.Minute)},
	}
	store(t, repo, g)
	if err := exit(s, "eliminate", "2"); err != nil {
		t.Fatal(err)
	}
	g = load(t, repo)
	status := map[string]string{}
	for _, c := range g.Eliminations {
		status[c.ID] = c.Status
	}
	if status["e1"] != "cancelled" || status["e2"] != "cancelled" || status["e3"] != "pending" {
		t.Fatalf("claims: %v", status)
	}
	if len(g.Withdrawals) != 1 || g.Withdrawals[0].PlayerID != "4" {
		t.Fatalf("withdrawals: %+v", g.Withdrawals)
	}
	assertNoKills(t, g)
	// The victim's banner is gone: no claim is visible to the former victim.
	v := services.View(g, models.Access{GameID: g.ID, PlayerID: "2"})
	for _, c := range v.Eliminations {
		if c.Status == "pending" {
			t.Fatal("a pending claim is still visible to the removed player")
		}
	}
	if v.Me.Elimination != nil {
		t.Fatal("organizer elimination produced a killer receipt")
	}
}

func TestOrganizerExitInFallbackMode(t *testing.T) {
	// Team a holds 3 of 5 players, so no safe circle exists: a0->3, a1->4,
	// a2->3, b3->0, c4->0 (shared victims, nobody hunts a2 or a1).
	s, repo := rerollGame(t, 5, []string{"a", "a", "a", "b", "c"})
	g := load(t, repo)
	for i, v := range []string{"3", "4", "3", "0", "0"} {
		g.Players[i].VictimID = v
	}
	store(t, repo, g)

	// Nobody hunts player 2: nothing to inherit, nobody else changes.
	if err := exit(s, "remove", "2"); err != nil {
		t.Fatal(err)
	}
	after := load(t, repo)
	if len(changedMarkers(after)) != 0 {
		t.Fatalf("notices without a change: %v", changedMarkers(after))
	}

	// Player 0 is hunted by two (3 and 4): one inherits, the other is re-targeted.
	if err := exit(s, "eliminate", "0"); err != nil {
		t.Fatal(err)
	}
	after = load(t, repo)
	for _, id := range []string{"1", "3", "4"} {
		p := player(after, id)
		v := player(after, p.VictimID)
		if v.ID == "" || v.EliminatedAt != nil || v.WithdrawnAt != nil || v.TeamID == p.TeamID {
			t.Fatalf("%s left with an invalid victim %q", id, p.VictimID)
		}
	}
	if marks := changedMarkers(after); !marks["3"] && !marks["4"] {
		t.Fatalf("no hunter of the leaver was notified: %v", marks)
	}
	assertNoKills(t, after)
}

func TestOrganizerExitRules(t *testing.T) {
	ctx := context.Background()
	s, repo := rerollGame(t, 4, nil)
	player := models.Access{GameID: "reroll-game", PlayerID: "1"}
	if err := s.RemovePlayer(ctx, player, "2"); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player removing: %v", err)
	}
	if err := s.EliminatePlayer(ctx, player, "2"); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player eliminating: %v", err)
	}
	if err := exit(s, "eliminate", "nobody"); !errors.Is(err, services.ErrNotFound) {
		t.Fatalf("unknown player: %v", err)
	}
	g := load(t, repo)
	g.Status = "lobby"
	store(t, repo, g)
	if err := exit(s, "eliminate", "2"); !errors.Is(err, services.ErrNotActive) {
		t.Fatalf("eliminate in the lobby: %v", err)
	}
	g.Status = "ended"
	store(t, repo, g)
	if err := exit(s, "eliminate", "2"); !errors.Is(err, services.ErrNotActive) {
		t.Fatalf("eliminate in an ended game: %v", err)
	}
	if err := exit(s, "remove", "2"); !errors.Is(err, services.ErrGameEnded) {
		t.Fatalf("remove in an ended game: %v", err)
	}
}

func TestOnlyTheAffectedPlayerAndTheHunterLearnOfAnOrganizerExit(t *testing.T) {
	s, repo := rerollGame(t, 6, nil)
	if err := exit(s, "eliminate", "2"); err != nil {
		t.Fatal(err)
	}
	g := load(t, repo)
	for _, p := range g.Players {
		v := services.View(g, models.Access{GameID: g.ID, PlayerID: p.ID})
		data, _ := json.Marshal(v)
		if has := strings.Contains(string(data), "removedByOrganizer"); has != (p.ID == "2") {
			t.Fatalf("player %s sees removedByOrganizer=%v", p.ID, has)
		}
		if has := strings.Contains(string(data), "assignmentChangedAt"); has != (p.ID == "1") {
			t.Fatalf("player %s sees assignmentChangedAt=%v", p.ID, has)
		}
	}
	data, _ := json.Marshal(services.View(g, rerollOrganizer))
	if strings.Contains(string(data), "removedByOrganizer") {
		t.Fatal("the organizer's view carries the marker")
	}
	// What everybody sees is just the status the board already shows.
	for _, p := range services.View(g, models.Access{GameID: g.ID, PlayerID: "4"}).Participants {
		if p.ID == "2" && p.Status != "eliminated" {
			t.Fatalf("board status %q", p.Status)
		}
	}
}

func TestResultsAndRecapLabelOrganizerExitsAndKeepKillCounts(t *testing.T) {
	// a0 b1 a2 b3: team game, so the results list members and fates.
	s, repo := rerollGame(t, 4, []string{"a", "b", "a", "b"})
	g := load(t, repo)
	g.Players[3].ConfirmedKills = 0
	store(t, repo, g)
	if err := exit(s, "eliminate", "1"); err != nil {
		t.Fatal(err)
	}
	if err := exit(s, "remove", "3"); err != nil {
		t.Fatal(err)
	}
	g = load(t, repo)
	if g.Status != "ended" {
		t.Fatalf("status %s", g.Status)
	}
	result, err := services.ResultOf(g)
	if err != nil {
		t.Fatal(err)
	}
	fates := map[string]models.ResultMember{}
	for _, team := range result.Teams {
		for _, m := range team.Members {
			fates[m.ID] = m
		}
	}
	if m := fates["1"]; m.Fate != models.FateEliminated || !m.ByOrganizer || m.EliminatedBy != nil {
		t.Fatalf("organizer-eliminated member: %+v", m)
	}
	if m := fates["3"]; m.Fate != models.FateWithdrew || m.EliminatedBy != nil {
		t.Fatalf("removed member: %+v", m)
	}
	for _, st := range result.Standings {
		if st.Kills != 0 {
			t.Fatalf("kill counts changed: %+v", st)
		}
	}
	recap, err := services.RecapOf(g)
	if err != nil {
		t.Fatal(err)
	}
	if recap.Summary.Eliminations != 0 || recap.Summary.Withdrawals != 1 || recap.Awards.FirstElimination != nil {
		t.Fatalf("recap counted organizer exits as kills: %+v", recap.Summary)
	}
	byOrganizer := 0
	for _, ev := range recap.Timeline {
		if ev.ByOrganizer {
			byOrganizer++
		}
	}
	if byOrganizer != 2 {
		t.Fatalf("timeline: %+v", recap.Timeline)
	}
}
