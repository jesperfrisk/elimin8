package services

import (
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

func fallbackGame(players ...models.Player) *models.Game {
	now := time.Now()
	g := &models.Game{Mode: models.ModeTeam, Players: players}
	for i := range g.Players {
		g.Players[i].JoinedAt = &now
		g.Players[i].Number = i + 1
		g.Players[i].Mission = "m-" + g.Players[i].ID
	}
	startActive(g)
	return g
}

func fp(id, team, victim string) models.Player {
	return models.Player{ID: id, TeamID: team, VictimID: victim}
}

func victimOf(g *models.Game, id string) string {
	for _, p := range g.Players {
		if p.ID == id {
			return p.VictimID
		}
	}
	return "?"
}

func assertAllTargetsValid(t *testing.T, g *models.Game) {
	t.Helper()
	for i := range g.Players {
		if p := &g.Players[i]; stillPlaying(p) && !validTarget(g, p) {
			t.Fatalf("%s has invalid target %q", p.ID, p.VictimID)
		}
	}
}

// The killer inherits a teammate as victim, so it gets the least-hunted
// opponent instead; the other hunter of the dead victim keeps its mission.
func TestFallbackEliminationTeammateInheritanceUsesLeastHunted(t *testing.T) {
	now := time.Now()
	g := fallbackGame(fp("a1", "A", "b1"), fp("b1", "B", "a2"), fp("a2", "A", "c1"), fp("c1", "C", "a1"), fp("a3", "A", "b1"))
	transferElimination(g, &g.Players[0], &g.Players[1], now)
	if g.Status != "active" {
		t.Fatalf("game must continue: %s", g.Status)
	}
	assertAllTargetsValid(t, g)
	// c1 is the only opponent left: everybody hunts it.
	if victimOf(g, "a1") != "c1" || victimOf(g, "a3") != "c1" || victimOf(g, "a2") != "c1" {
		t.Fatalf("all A hunt c1: %+v", g.Players)
	}
	if g.Players[0].Mission != "m-b1" || g.Players[4].Mission != "m-a3" {
		t.Fatalf("killer inherits the mission, other hunter keeps its own: %+v", g.Players)
	}
}

func TestFallbackKillerInheritsNonTeammateVictim(t *testing.T) {
	now := time.Now()
	g := fallbackGame(fp("a1", "A", "b1"), fp("b1", "B", "c1"), fp("a2", "A", "c1"), fp("a3", "A", "c1"), fp("c1", "C", "a1"))
	transferElimination(g, &g.Players[0], &g.Players[1], now)
	if g.Status != "active" || victimOf(g, "a1") != "c1" {
		t.Fatalf("killer should inherit c1: %s %+v", g.Status, g.Players)
	}
	assertAllTargetsValid(t, g)
}

func TestFallbackWithdrawalReassignsWithoutCreditingAKill(t *testing.T) {
	now := time.Now()
	g := fallbackGame(fp("a1", "A", "b1"), fp("b1", "B", "a1"), fp("a2", "A", "c1"), fp("a3", "A", "c1"), fp("c1", "C", "a1"))
	withdrawPlayer(g, &g.Players[0], &g.Players[1], now)
	if g.Status != "active" || victimOf(g, "a1") != "c1" || victimOf(g, "a2") != "c1" {
		t.Fatalf("unexpected state: %s %+v", g.Status, g.Players)
	}
	if g.Players[0].ConfirmedKills != 0 {
		t.Fatal("withdrawal credited a kill")
	}
	assertAllTargetsValid(t, g)
}

func TestFallbackLeastHuntedAndTieBreak(t *testing.T) {
	g := fallbackGame(fp("a1", "A", ""), fp("b1", "B", "a1"), fp("c1", "C", "a1"), fp("a2", "A", "b1"))
	assignFallbackTargets(g)
	if victimOf(g, "a1") != "c1" { // b1 has one hunter (a2), c1 none
		t.Fatalf("least hunted: %s", victimOf(g, "a1"))
	}
	if victimOf(g, "a2") != "b1" {
		t.Fatal("unaffected hunter must keep its victim")
	}
	g = fallbackGame(fp("a1", "A", ""), fp("b1", "B", "a1"), fp("c1", "C", "a1"))
	assignFallbackTargets(g)
	if victimOf(g, "a1") != "b1" {
		t.Fatalf("tie-break on lowest number: %s", victimOf(g, "a1"))
	}
}
