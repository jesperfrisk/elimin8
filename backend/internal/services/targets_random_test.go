package services_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
	"github.com/jesperfrisk/elimin8/backend/internal/testutil"
)

var randomOwner = models.Access{GameID: "random"}

func as(id string) models.Access { return models.Access{GameID: "random", PlayerID: id} }

// randomGame starts a game in random target mode. teams lists the team sizes;
// none means an individual game with count players.
func randomGame(t *testing.T, count int, teams ...int) (*services.GameService, *testutil.Memory) {
	t.Helper()
	now := time.Now().UTC()
	g := &models.Game{ID: "random", Status: "lobby", Revision: 1, TargetMode: models.TargetsRandom}
	for i := 0; i < 30; i++ {
		g.Missions = append(g.Missions, models.LobbyMission{ID: fmt.Sprint(i), Text: fmt.Sprint("Mission ", i), Enabled: true})
	}
	add := func(team string) {
		id := fmt.Sprint(len(g.Players))
		g.Players = append(g.Players, models.Player{ID: id, Number: len(g.Players) + 1, Name: "Player " + id, JoinedAt: &now, TeamID: team})
	}
	for i := 0; i < count && len(teams) == 0; i++ {
		add("")
	}
	for i, size := range teams {
		g.Mode = models.ModeTeam
		team := fmt.Sprint("team", i)
		g.Teams = append(g.Teams, models.Team{ID: team, Name: team})
		for j := 0; j < size; j++ {
			add(team)
		}
	}
	repo := testutil.NewMemory()
	if err := repo.Insert(context.Background(), g); err != nil {
		t.Fatal(err)
	}
	s := services.NewGameService(repo)
	if err := s.Transition(context.Background(), randomOwner, "start"); err != nil {
		t.Fatal(err)
	}
	return s, repo
}

func randomState(t *testing.T, repo *testutil.Memory) *models.Game {
	t.Helper()
	g, err := repo.Get(context.Background(), "random")
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func pl(g *models.Game, id string) *models.Player {
	for i := range g.Players {
		if g.Players[i].ID == id {
			return &g.Players[i]
		}
	}
	return nil
}

func alive(p *models.Player) bool {
	return p != nil && p.Included && p.EliminatedAt == nil && p.WithdrawnAt == nil
}

// checkTargets fails unless every living player has a living target who is
// neither themselves nor a teammate. It returns each target's hunters.
func checkTargets(t *testing.T, g *models.Game) map[string][]string {
	t.Helper()
	hunters := map[string][]string{}
	for i := range g.Players {
		p := &g.Players[i]
		if !alive(p) || g.Status != "active" {
			continue
		}
		v := pl(g, p.VictimID)
		if !alive(v) || v.ID == p.ID || (g.Mode == models.ModeTeam && v.TeamID == p.TeamID) {
			t.Fatalf("player %s (%s) has a bad target %q", p.ID, p.TeamID, p.VictimID)
		}
		if p.Mission == "" {
			t.Fatalf("player %s has no mission", p.ID)
		}
		hunters[p.VictimID] = append(hunters[p.VictimID], p.ID)
	}
	return hunters
}

// setTargets overrides the targets of a running game.
func setTargets(t *testing.T, repo *testutil.Memory, targets map[string]string) {
	t.Helper()
	g := randomState(t, repo)
	for id, target := range targets {
		pl(g, id).VictimID = target
	}
	repo.Games[g.ID] = g
}

func report(t *testing.T, s *services.GameService, killer, victim string) models.Elimination {
	t.Helper()
	claim, err := s.ReportElimination(context.Background(), as(killer), victim)
	if err != nil {
		t.Fatalf("%s reports %s: %v", killer, victim, err)
	}
	return claim
}

func respond(t *testing.T, s *services.GameService, claim models.Elimination, accept bool) {
	t.Helper()
	if err := s.RespondElimination(context.Background(), as(claim.VictimID), claim.ID, accept); err != nil {
		t.Fatal(err)
	}
}

func TestRandomTargetsDeal(t *testing.T) {
	shared, unhunted := false, false
	for _, count := range []int{2, 3, 5, 12} {
		for run := 0; run < 40; run++ {
			_, repo := randomGame(t, count)
			hunters := checkTargets(t, randomState(t, repo))
			for id, list := range hunters {
				shared = shared || len(list) > 1
				if len(list) > 3 {
					t.Fatalf("%d players: %s has %d hunters", count, id, len(list))
				}
			}
			unhunted = unhunted || len(hunters) < count
		}
	}
	if !shared || !unhunted {
		t.Fatal("random targets never shared a target")
	}
}

func TestRandomTargetsDealInTeams(t *testing.T) {
	// limit: whether the teams allow at most three hunters each.
	for _, tc := range []struct {
		teams []int
		limit bool
	}{{[]int{1, 1}, true}, {[]int{3, 3}, true}, {[]int{3, 1}, true}, {[]int{6, 1, 1}, true}, {[]int{9, 3}, true}, {[]int{4, 3, 2, 1}, true}, {[]int{8, 1}, false}} {
		for run := 0; run < 40; run++ {
			_, repo := randomGame(t, 0, tc.teams...)
			for id, list := range checkTargets(t, randomState(t, repo)) {
				if tc.limit && len(list) > 3 {
					t.Fatalf("teams %v: %s has %d hunters", tc.teams, id, len(list))
				}
			}
		}
	}
}

func TestRandomTargetsAfterAKill(t *testing.T) {
	s, repo := randomGame(t, 6)
	// 0, 1 and 2 hunt 5; 3 hunts 4.
	setTargets(t, repo, map[string]string{"0": "5", "1": "5", "2": "5", "3": "4", "4": "3", "5": "0"})
	before := randomState(t, repo)
	// Two hunters report the same target: neither is refused.
	first, second := report(t, s, "0", "5"), report(t, s, "1", "5")
	if _, err := s.ReportElimination(context.Background(), as("0"), "5"); !errors.Is(err, services.ErrPendingElimination) {
		t.Fatalf("a hunter's second report: %v", err)
	}
	respond(t, s, first, false) // declining one leaves the other open
	g := randomState(t, repo)
	if g.Eliminations[1].Status != "pending" || pl(g, "0").VictimID != "5" {
		t.Fatalf("declining touched the other report: %+v", g.Eliminations)
	}
	first = report(t, s, "0", "5")
	respond(t, s, second, true)

	g = randomState(t, repo)
	checkTargets(t, g)
	for _, c := range g.Eliminations {
		if c.ID == first.ID && c.Status != "cancelled" {
			t.Fatalf("the other hunter's report is %s", c.Status)
		}
	}
	if pl(g, "1").ConfirmedKills != 1 || pl(g, "0").ConfirmedKills != 0 {
		t.Fatal("the kill went to the wrong hunter")
	}
	if pl(g, "1").Mission != pl(before, "5").Mission {
		t.Fatal("the killer did not take over the mission")
	}
	if pl(g, "1").AssignmentChangedAt != nil {
		t.Fatal("the killer got the notice")
	}
	for _, id := range []string{"0", "2"} {
		if p := pl(g, id); p.Mission != pl(before, id).Mission || p.AssignmentChangedAt == nil {
			t.Fatalf("hunter %s: mission or notice wrong: %+v", id, p)
		}
	}
	for _, id := range []string{"3", "4"} {
		if p := pl(g, id); p.VictimID != pl(before, id).VictimID || p.AssignmentChangedAt != nil {
			t.Fatalf("bystander %s was changed: %+v", id, p)
		}
	}
}

func TestRandomTargetsAfterAPlayerLeaves(t *testing.T) {
	ctx := context.Background()
	for name, leave := range map[string]func(*services.GameService) error{
		"remove":    func(s *services.GameService) error { return s.RemovePlayer(ctx, randomOwner, "4") },
		"eliminate": func(s *services.GameService) error { return s.EliminatePlayer(ctx, randomOwner, "4") },
		"withdraw": func(s *services.GameService) error {
			r, err := s.RequestWithdrawal(ctx, as("4"))
			if err != nil {
				return err
			}
			return s.ConfirmWithdrawal(ctx, as("4"), r.Token)
		},
	} {
		for _, targets := range []map[string]string{
			{"0": "4", "1": "4", "2": "3", "3": "2", "4": "0"}, // two hunters
			{"0": "1", "1": "0", "2": "3", "3": "2", "4": "0"}, // nobody hunts the leaver
		} {
			s, repo := randomGame(t, 5)
			setTargets(t, repo, targets)
			before := randomState(t, repo)
			if err := leave(s); err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			g := randomState(t, repo)
			checkTargets(t, g)
			for id, target := range targets {
				if id == "4" {
					continue
				}
				p := pl(g, id)
				if p.Mission != pl(before, id).Mission {
					t.Fatalf("%s: hunter %s lost their mission", name, id)
				}
				if hunted := target == "4"; (p.AssignmentChangedAt != nil) != hunted || (p.VictimID != target) != hunted {
					t.Fatalf("%s: player %s: %+v", name, id, p)
				}
			}
		}
	}
}

func TestRandomTargetsPlayedToTheEnd(t *testing.T) {
	for _, teams := range [][]int{nil, {3, 3}, {5, 1}, {2, 2, 2}} {
		for run := 0; run < 25; run++ {
			s, repo := randomGame(t, 6, teams...)
			for step := 0; ; step++ {
				g := randomState(t, repo)
				checkTargets(t, g)
				if g.Status == "ended" {
					if g.WinnerID == "" {
						t.Fatalf("teams %v: no winner", teams)
					}
					break
				}
				if step > 10 {
					t.Fatalf("teams %v: the game never ends", teams)
				}
				for i := range g.Players {
					if p := &g.Players[i]; alive(p) {
						respond(t, s, report(t, s, p.ID, p.VictimID), true)
						break
					}
				}
			}
		}
	}
}

func TestRandomTargetsRerolls(t *testing.T) {
	ctx := context.Background()
	for run := 0; run < 25; run++ {
		s, repo := randomGame(t, 0, 3, 3)
		before := randomState(t, repo)
		if err := s.RerollPlayer(ctx, randomOwner, "0"); err != nil {
			t.Fatal(err)
		}
		g := randomState(t, repo)
		checkTargets(t, g)
		for i := range g.Players {
			p, was := &g.Players[i], &before.Players[i]
			if chosen := p.ID == "0"; (p.VictimID != was.VictimID) != chosen || (p.Mission != was.Mission) != chosen || (p.AssignmentChangedAt != nil) != chosen {
				t.Fatalf("player %s after rerolling 0: %+v", p.ID, p)
			}
		}
		if err := s.RerollAll(ctx, randomOwner); err != nil {
			t.Fatal(err)
		}
		g = randomState(t, repo)
		checkTargets(t, g)
		for i := range g.Players {
			if g.Players[i].AssignmentChangedAt == nil {
				t.Fatal("reroll all missed somebody")
			}
		}
	}

	s, repo := randomGame(t, 2)
	if err := s.RerollPlayer(ctx, randomOwner, "0"); !errors.Is(err, services.ErrRerollImpossible) {
		t.Fatalf("reroll with one possible target: %v", err)
	}
	checkTargets(t, randomState(t, repo))

	s, repo = randomGame(t, 4)
	setTargets(t, repo, map[string]string{"0": "1"})
	report(t, s, "0", "1")
	if err := s.RerollPlayer(ctx, randomOwner, "0"); !errors.Is(err, services.ErrPendingElimination) {
		t.Fatalf("reroll with a pending report: %v", err)
	}
}

// Everybody else already has three hunters: the reroll still finds a new one.
func TestRandomTargetsRerollAtTheHunterLimit(t *testing.T) {
	s, repo := randomGame(t, 0, 7, 2)
	setTargets(t, repo, map[string]string{"0": "7", "1": "8", "2": "8", "3": "8", "4": "7", "5": "8", "6": "8"})
	if err := s.RerollPlayer(context.Background(), randomOwner, "0"); err != nil {
		t.Fatal(err)
	}
	if got := pl(randomState(t, repo), "0").VictimID; got != "8" {
		t.Fatalf("target %q, want 8", got)
	}
}

func TestRandomTargetsSettingAndViews(t *testing.T) {
	ctx := context.Background()
	circle, random, bogus := models.TargetsCircle, models.TargetsRandom, models.TargetMode("x")
	team := models.ModeTeam
	s, repo := randomGame(t, 4)
	g := randomState(t, repo)
	if v := services.View(g, randomOwner); v.TargetMode != random {
		t.Fatalf("organizer sees %q", v.TargetMode)
	}
	if v := services.View(g, as("0")); v.TargetMode != "" {
		t.Fatalf("a player sees %q", v.TargetMode)
	}
	if err := s.SetSettings(ctx, randomOwner, nil, &circle); !errors.Is(err, services.ErrAlreadyStarted) {
		t.Fatalf("changed after the start: %v", err)
	}

	g.Status, g.StartedAt, g.TargetMode = "lobby", nil, ""
	repo.Games[g.ID] = g
	if v := services.View(g, randomOwner); v.TargetMode != circle {
		t.Fatalf("the default is %q", v.TargetMode)
	}
	if err := s.SetSettings(ctx, as("0"), nil, &random); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player: %v", err)
	}
	for _, err := range []error{s.SetSettings(ctx, randomOwner, nil, nil), s.SetSettings(ctx, randomOwner, nil, &bogus)} {
		if !errors.Is(err, services.ErrInvalid) {
			t.Fatalf("invalid settings: %v", err)
		}
	}
	// Each setting leaves the other alone.
	if err := s.SetSettings(ctx, randomOwner, nil, &random); err != nil {
		t.Fatal(err)
	}
	if err := s.SetSettings(ctx, randomOwner, &team, nil); err != nil {
		t.Fatal(err)
	}
	if g := randomState(t, repo); g.TargetMode != random || g.Mode != team {
		t.Fatalf("settings: %q %q", g.TargetMode, g.Mode)
	}
}

// The circle still refuses a second report against the same victim.
func TestCircleStillAllowsOneReportPerVictim(t *testing.T) {
	s, repo, a := eliminationGame(t, 4)
	g, _ := repo.Get(context.Background(), a[0].GameID)
	g.Players[2].VictimID = "1"
	repo.Games[g.ID] = g
	if _, err := s.ReportElimination(context.Background(), a[0], "1"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ReportElimination(context.Background(), a[2], "1"); !errors.Is(err, services.ErrPendingElimination) {
		t.Fatalf("second report: %v", err)
	}
}
