package services_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func claimMission(t *testing.T, g *models.Game, actor models.Access) string {
	t.Helper()
	view := services.View(g, actor)
	for _, c := range view.Eliminations {
		if c.Status == "pending" {
			return c.Mission
		}
	}
	return ""
}

func TestPendingClaimMissionOnlyForVictimKillerAndOrganizer(t *testing.T) {
	ctx := context.Background()
	s, repo, a := eliminationGame(t, 4)
	if _, err := s.ReportElimination(ctx, a[0], a[1].PlayerID); err != nil {
		t.Fatal(err)
	}
	g, _ := repo.Get(ctx, a[0].GameID)
	if g.Eliminations[0].Mission != "Mission 0" {
		t.Fatalf("mission not snapshotted at report time: %q", g.Eliminations[0].Mission)
	}
	organizer := models.Access{GameID: a[0].GameID}
	for name, actor := range map[string]models.Access{"victim": a[1], "killer": a[0], "organizer": organizer} {
		if got := claimMission(t, g, actor); got != "Mission 0" {
			t.Fatalf("%s should see the reported mission, got %q", name, got)
		}
	}
	// Everyone else, and every non-player surface, must not carry the text.
	surfaces := map[string]any{
		"player 2":  services.View(g, a[2]),
		"player 3":  services.View(g, a[3]),
		"board":     services.BuildBoard(g, time.Now()),
		"killboard": services.KillBoard(g),
	}
	if recap, err := services.RecapOf(g); err == nil {
		surfaces["recap"] = recap
	}
	for name, surface := range surfaces {
		data, _ := json.Marshal(surface)
		if strings.Contains(string(data), "Mission 0") {
			t.Fatalf("reported mission leaked to %s: %s", name, data)
		}
	}
	// The raw model never serializes it either.
	data, _ := json.Marshal(g.Eliminations)
	if strings.Contains(string(data), "Mission 0") {
		t.Fatalf("model leaks mission: %s", data)
	}
}

func TestReportedMissionSurvivesKillerInheritingAnother(t *testing.T) {
	ctx := context.Background()
	s, repo, a := eliminationGame(t, 4)
	claim, err := s.ReportElimination(ctx, a[0], a[1].PlayerID)
	if err != nil {
		t.Fatal(err)
	}
	g, _ := repo.Get(ctx, a[0].GameID)
	g.Players[0].Mission = "Changed mission" // killer inherited something else meanwhile
	if got := claimMission(t, g, a[1]); got != "Mission 0" {
		t.Fatalf("banner mission changed after report: %q", got)
	}
	if err = s.RespondElimination(ctx, a[1], claim.ID, true); err != nil {
		t.Fatal(err)
	}
	g, _ = repo.Get(ctx, a[0].GameID)
	if g.Eliminations[0].Mission != "Mission 0" {
		t.Fatalf("accept replaced the snapshot: %q", g.Eliminations[0].Mission)
	}
	r := services.View(g, a[1]).Me.Elimination
	if r == nil || r.Mission == nil || *r.Mission != "Mission 0" {
		t.Fatalf("receipt should match the reported mission: %+v", r)
	}
	// Once answered, the claim no longer carries the mission for anyone.
	for _, actor := range []models.Access{a[0], a[1], {GameID: a[0].GameID}} {
		if got := claimMission(t, g, actor); got != "" {
			t.Fatalf("resolved claim still carries mission: %q", got)
		}
	}
}

func TestLegacyPendingClaimFallsBackToKillersCurrentMission(t *testing.T) {
	ctx := context.Background()
	s, repo, a := eliminationGame(t, 4)
	claim, err := s.ReportElimination(ctx, a[0], a[1].PlayerID)
	if err != nil {
		t.Fatal(err)
	}
	g, _ := repo.Get(ctx, a[0].GameID)
	g.Eliminations[0].Mission = "" // stored before report-time snapshots
	for name, actor := range map[string]models.Access{"victim": a[1], "organizer": {GameID: a[0].GameID}} {
		if got := claimMission(t, g, actor); got != "Mission 0" {
			t.Fatalf("legacy claim %s view should fall back to killer's mission, got %q", name, got)
		}
	}
	if got := claimMission(t, g, a[2]); got != "" {
		t.Fatalf("legacy fallback leaked to bystander: %q", got)
	}
	// Accepting a legacy claim still records the killer's current mission.
	repo.Games[g.ID].Eliminations[0].Mission = "" // same legacy record, in storage
	if err = s.RespondElimination(ctx, a[1], claim.ID, true); err != nil {
		t.Fatal(err)
	}
	g, _ = repo.Get(ctx, a[0].GameID)
	if r := services.View(g, a[1]).Me.Elimination; r == nil || r.Mission == nil || *r.Mission != "Mission 0" {
		t.Fatalf("legacy accept lost mission: %+v", r)
	}
}
