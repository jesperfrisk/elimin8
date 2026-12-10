package services_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
	"github.com/jesperfrisk/elimin8/backend/internal/testutil"
)

func asJSON(t *testing.T, v any) string {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func blackoutGame(t *testing.T, count int, threshold *int, style models.BlackoutStyle) (*services.GameService, *testutil.Memory, []models.Access, models.Access) {
	t.Helper()
	s, repo, a := eliminationGame(t, count)
	owner := models.Access{GameID: a[0].GameID}
	if err := s.SetBlackout(context.Background(), owner, threshold, style); err != nil {
		t.Fatal(err)
	}
	return s, repo, a, owner
}

func isDark(t *testing.T, repo *testutil.Memory, id string) bool {
	t.Helper()
	g, err := repo.Get(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	return services.BoardDark(g)
}

func TestBlackoutAutomaticAfterEveryWayOut(t *testing.T) {
	ctx := context.Background()
	exits := map[string]func(*testing.T, *services.GameService, []models.Access, models.Access){
		"elimination": func(t *testing.T, s *services.GameService, a []models.Access, _ models.Access) {
			kill(t, s, a[0], a[1])
		},
		"organizer eliminates": func(t *testing.T, s *services.GameService, _ []models.Access, owner models.Access) {
			if err := s.EliminatePlayer(ctx, owner, "1"); err != nil {
				t.Fatal(err)
			}
		},
		"organizer removes": func(t *testing.T, s *services.GameService, _ []models.Access, owner models.Access) {
			if err := s.RemovePlayer(ctx, owner, "1"); err != nil {
				t.Fatal(err)
			}
		},
		"withdrawal": func(t *testing.T, s *services.GameService, a []models.Access, _ models.Access) {
			request, err := s.RequestWithdrawal(ctx, a[1])
			if err != nil {
				t.Fatal(err)
			}
			if err = s.ConfirmWithdrawal(ctx, a[1], request.Token); err != nil {
				t.Fatal(err)
			}
		},
	}
	for name, exit := range exits {
		s, repo, a, owner := blackoutGame(t, 4, intp(3), models.BlackoutCounts)
		if isDark(t, repo, owner.GameID) {
			t.Fatalf("%s: dark above the threshold", name)
		}
		exit(t, s, a, owner)
		if !isDark(t, repo, owner.GameID) {
			t.Fatalf("%s: not dark at the threshold", name)
		}
	}
}

func TestBlackoutFromStartAndLitOutsideActiveGame(t *testing.T) {
	s, repo, a, owner := blackoutGame(t, 2, intp(5), models.BlackoutBlack)
	if !isDark(t, repo, owner.GameID) {
		t.Fatal("not dark from the start")
	}
	g, _ := repo.Get(context.Background(), owner.GameID)
	g.Status = "lobby"
	if services.BoardDark(g) {
		t.Fatal("lobby is dark")
	}
	kill(t, s, a[0], a[1])
	g, _ = repo.Get(context.Background(), owner.GameID)
	board := services.BuildBoard(g, time.Now())
	if g.Status != "ended" || services.BoardDark(g) || board.Dark != nil || len(board.Players) != 2 {
		t.Fatalf("the ended board did not light up: %s", asJSON(t, board))
	}
	if view := services.View(g, a[1]); view.Participants[1].Status != "eliminated" {
		t.Fatalf("participants still hidden after the end: %s", asJSON(t, view))
	}
}

func TestBlackoutManualChoiceWinsUntilAnotherThresholdIsSaved(t *testing.T) {
	ctx := context.Background()
	s, repo, a, owner := blackoutGame(t, 6, intp(5), models.BlackoutCounts)
	check := func(step string, want bool) {
		t.Helper()
		if isDark(t, repo, owner.GameID) != want {
			t.Fatalf("%s: dark = %v, want %v", step, !want, want)
		}
	}
	set := func(threshold *int, style models.BlackoutStyle) {
		t.Helper()
		if err := s.SetBlackout(ctx, owner, threshold, style); err != nil {
			t.Fatal(err)
		}
	}
	manual := func(dark bool) {
		t.Helper()
		if err := s.SetBoardDark(ctx, owner, dark); err != nil {
			t.Fatal(err)
		}
	}
	manual(true)
	check("darkened by hand above the threshold", true)
	manual(false)
	check("lit by hand", false)
	kill(t, s, a[0], a[1])
	check("lit by hand, threshold passed", false)
	set(intp(5), models.BlackoutBlack)
	check("only the style changed", false)
	set(intp(3), models.BlackoutBlack)
	check("new threshold not reached yet", false)
	kill(t, s, a[0], a[2])
	check("four left", false)
	kill(t, s, a[0], a[3])
	check("new threshold reached", true)
	set(nil, models.BlackoutBlack)
	check("threshold turned off", false)
	manual(true)
	set(nil, models.BlackoutCounts)
	check("darkened by hand without a threshold", true)
}

func TestBlackoutBoardPayload(t *testing.T) {
	for _, style := range []models.BlackoutStyle{models.BlackoutCounts, models.BlackoutBlack} {
		s, repo, a, owner := blackoutGame(t, 5, intp(4), style)
		kill(t, s, a[0], a[1])
		g, _ := repo.Get(context.Background(), owner.GameID)
		ends := time.Now().Add(time.Hour)
		g.Timer = &models.Timer{DurationMinutes: 60, EndsAt: &ends}
		body := asJSON(t, services.BuildBoard(g, time.Now()))
		for _, leak := range []string{"Player ", `"id"`, "eliminated", "photoUrl"} {
			if strings.Contains(body, leak) {
				t.Fatalf("%s leaks %q: %s", style, leak, body)
			}
		}
		if !strings.Contains(body, fmt.Sprintf(`"dark":%q`, style)) || !strings.Contains(body, `"players":[]`) || !strings.Contains(body, `"remainingSeconds":`) {
			t.Fatalf("%s: unexpected payload %s", style, body)
		}
		counts := strings.Contains(body, `"activeCount":4`) && strings.Contains(body, `"outCount":1`)
		if style == models.BlackoutCounts && !counts {
			t.Fatalf("counts missing: %s", body)
		}
		if style == models.BlackoutBlack && strings.Contains(body, "Count") {
			t.Fatalf("black board leaks counts: %s", body)
		}

		// The public topic follows the payload: a death is announced on a
		// counts board and must go unnoticed on a black one.
		before := services.BoardDigest(g)
		now := time.Now()
		g.Players[2].EliminatedAt = &now
		if changed := services.BoardDigest(g) != before; changed != (style == models.BlackoutCounts) {
			t.Fatalf("%s: digest changed = %v", style, changed)
		}
	}
}

func TestBlackoutHidesStatusFromPlayersButNotOrganizer(t *testing.T) {
	s, repo, a, owner := blackoutGame(t, 5, intp(4), models.BlackoutCounts)
	g, _ := repo.Get(context.Background(), owner.GameID)
	g.Mode = models.ModeTeam
	g.Teams = []models.Team{{ID: "r", Name: "Red"}, {ID: "b", Name: "Blue"}}
	for i := range g.Players {
		g.Players[i].TeamID = []string{"r", "b", "r", "b", "b"}[i]
	}
	repo.Games[g.ID] = g
	kill(t, s, a[0], a[1])
	g, _ = repo.Get(context.Background(), owner.GameID)

	// Survivor, the eliminated player and their living teammate all get it.
	for _, player := range []models.Access{a[0], a[1], a[3]} {
		view := services.View(g, player)
		if view.BoardDark == nil || !*view.BoardDark || view.Blackout != nil {
			t.Fatalf("player %s: boardDark/blackout wrong: %s", player.PlayerID, asJSON(t, view))
		}
		if len(view.Participants) != 5 || view.Participants[1].Name != "Player 1" {
			t.Fatalf("player %s: names missing: %s", player.PlayerID, asJSON(t, view))
		}
		list := asJSON(t, view.Participants)
		for _, leak := range []string{"status", "eliminatedAt", "active"} {
			if strings.Contains(list, leak) {
				t.Fatalf("player %s: participants leak %q: %s", player.PlayerID, leak, list)
			}
		}
	}
	// The whole response of a non-teammate names the dead player only as a
	// participant without status.
	if body := asJSON(t, services.View(g, a[2])); strings.Contains(body, "eliminated") {
		t.Fatalf("a bystander learns of the death: %s", body)
	}
	// Own teammates stay visible.
	members := map[string]string{}
	for _, m := range services.View(g, a[3]).Me.Team.Members {
		members[m.ID] = m.Status
	}
	if members["1"] != "eliminated" || members["4"] != "active" {
		t.Fatalf("teammates' status: %v", members)
	}

	view := services.View(g, owner)
	if view.BoardDark != nil || view.Blackout == nil || !view.Blackout.Dark || *view.Blackout.AliveThreshold != 4 {
		t.Fatalf("organizer blackout: %s", asJSON(t, view))
	}
	if view.Players[1].Status != "eliminated" || view.Participants[1].Status != "eliminated" || view.Participants[1].EliminatedAt == nil {
		t.Fatalf("organizer lost player data: %s", asJSON(t, view))
	}
}

func TestBlackoutUnusedLeavesEverythingAsBefore(t *testing.T) {
	s, repo, a := eliminationGame(t, 3)
	kill(t, s, a[0], a[1])
	g, _ := repo.Get(context.Background(), a[0].GameID)
	if g.Blackout != nil || services.BoardDark(g) {
		t.Fatal("dark without the setting")
	}
	view := services.View(g, a[2])
	if *view.BoardDark || view.Participants[1].Status != "eliminated" || view.Participants[1].EliminatedAt == nil {
		t.Fatalf("player view changed: %s", asJSON(t, view))
	}
	if body := asJSON(t, services.BuildBoard(g, time.Now())); !strings.Contains(body, `"dark":null`) || !strings.Contains(body, `"activeCount":2`) || strings.Contains(body, "outCount") {
		t.Fatalf("board changed: %s", body)
	}
	if b := services.View(g, models.Access{GameID: g.ID}).Blackout; b.AliveThreshold != nil || b.Style != models.BlackoutCounts || b.Dark {
		t.Fatalf("organizer default: %+v", b)
	}
}

func TestBlackoutRulesAndRoles(t *testing.T) {
	ctx := context.Background()
	s, repo, a, owner := blackoutGame(t, 3, nil, models.BlackoutCounts)
	before, _ := repo.Get(ctx, owner.GameID)
	for name, err := range map[string]error{
		"threshold": s.SetBlackout(ctx, owner, intp(1), models.BlackoutCounts),
		"style":     s.SetBlackout(ctx, owner, intp(2), "pink"),
		"no style":  s.SetBlackout(ctx, owner, intp(2), ""),
	} {
		if !errors.Is(err, services.ErrInvalid) {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if err := s.SetBlackout(ctx, a[0], intp(2), models.BlackoutCounts); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player set the threshold: %v", err)
	}
	if err := s.SetBoardDark(ctx, a[0], true); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player darkened the board: %v", err)
	}
	if g, _ := repo.Get(ctx, owner.GameID); g.Revision != before.Revision {
		t.Fatal("a refused change was saved")
	}
	if err := s.SetBoardDark(ctx, owner, true); err != nil {
		t.Fatal(err)
	}
	g, _ := repo.Get(ctx, owner.GameID)
	if g.Revision != before.Revision+1 {
		t.Fatalf("revision %d, want one write after %d", g.Revision, before.Revision)
	}
	for _, status := range []string{"lobby", "ended"} {
		g.Status = status
		repo.Games[g.ID] = g
		if err := s.SetBoardDark(ctx, owner, false); !errors.Is(err, services.ErrBlackoutNotActive) {
			t.Fatalf("%s: manual switch: %v", status, err)
		}
	}
	if err := s.SetBlackout(ctx, owner, nil, models.BlackoutCounts); !errors.Is(err, services.ErrGameEnded) {
		t.Fatalf("set after the end: %v", err)
	}
	g.Status = "lobby"
	repo.Games[g.ID] = g
	if err := s.SetBlackout(ctx, owner, intp(2), models.BlackoutBlack); err != nil {
		t.Fatalf("set in the lobby: %v", err)
	}
}
