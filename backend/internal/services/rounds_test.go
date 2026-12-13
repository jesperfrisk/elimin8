package services_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
	"github.com/jesperfrisk/elimin8/backend/internal/testutil"
)

// roundEnv is an active game with a fake clock (GameService.Now).
type roundEnv struct {
	t     *testing.T
	s     *services.GameService
	repo  *testutil.Memory
	a     []models.Access
	owner models.Access
	now   time.Time
}

// roundGame builds an active game of count players in a circle with six enabled
// missions, adjusted by edit (nil for none).
func roundGame(t *testing.T, count int, edit func(*models.Game)) *roundEnv {
	t.Helper()
	s, repo, a := eliminationGame(t, count)
	e := &roundEnv{t: t, s: s, repo: repo, a: a, owner: models.Access{GameID: a[0].GameID}, now: time.Date(2030, 1, 1, 12, 0, 0, 0, time.UTC)}
	s.Now = func() time.Time { return e.now }
	g := repo.Games[e.owner.GameID]
	for i := 0; i < 6; i++ {
		g.Missions = append(g.Missions, models.LobbyMission{ID: fmt.Sprint(i), Text: fmt.Sprint("Task ", i), Enabled: true})
	}
	for i := range g.Players {
		g.Players[i].Mission = fmt.Sprint("Task ", i%6)
	}
	if edit != nil {
		edit(g)
	}
	return e
}

func (e *roundEnv) game() *models.Game {
	e.t.Helper()
	g, err := e.repo.Get(context.Background(), e.owner.GameID)
	if err != nil {
		e.t.Fatal(err)
	}
	return g
}

func (e *roundEnv) setRounds(minutes *int, targets, missions bool) {
	e.t.Helper()
	if err := e.s.SetRounds(context.Background(), e.owner, minutes, targets, missions, false); err != nil {
		e.t.Fatal(err)
	}
}

func victimsOf(g *models.Game) []string {
	out := make([]string, len(g.Players))
	for i, p := range g.Players {
		out[i] = p.VictimID
	}
	return out
}

func missionsOf(g *models.Game) []string {
	out := make([]string, len(g.Players))
	for i, p := range g.Players {
		out[i] = p.Mission
	}
	return out
}

func TestRoundSettingsValidationAndRoles(t *testing.T) {
	s, repo, admission, owner, players := setup(t)
	ctx := context.Background()
	for _, bad := range []int{0, -1, services.MaxRoundMinutes + 1} {
		if err := s.SetRounds(ctx, owner, intp(bad), false, false, false); !errors.Is(err, services.ErrInvalid) {
			t.Fatalf("%d accepted: %v", bad, err)
		}
	}
	joined, _ := s.Login(ctx, admission.Game.InvitationCode, players[0].Code, "player")
	pa, _, _ := s.Authorize(ctx, joined.Token)
	if err := s.SetRounds(ctx, pa, intp(5), false, false, false); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player set rounds: %v", err)
	}
	if err := s.SetRounds(ctx, owner, intp(services.MaxRoundMinutes), true, false, false); err != nil {
		t.Fatal(err)
	}
	g, _ := repo.Get(ctx, owner.GameID)
	if g.Rounds == nil || *g.Rounds.Minutes != services.MaxRoundMinutes || !g.Rounds.ReshuffleTargets || g.Rounds.EndsAt != nil {
		t.Fatalf("unexpected lobby settings: %+v", g.Rounds)
	}
	organizer, player := services.View(g, owner), services.View(g, pa)
	if organizer.Rounds == nil || *organizer.Rounds.Minutes != services.MaxRoundMinutes || !organizer.Rounds.ReshuffleTargets || organizer.Rounds.ReshuffleMissions {
		t.Fatalf("organizer view: %+v", organizer.Rounds)
	}
	if player.Rounds != nil || organizer.Round != nil || player.Round != nil {
		t.Fatal("a lobby game has no running round, and players never see the settings")
	}
	if err := s.SetRounds(ctx, owner, nil, false, false, false); err != nil {
		t.Fatal(err)
	}
	if err := s.Transition(ctx, owner, "end"); err != nil {
		t.Fatal(err)
	}
	if err := s.SetRounds(ctx, owner, intp(5), false, false, false); !errors.Is(err, services.ErrGameEnded) {
		t.Fatalf("set after the game ended: %v", err)
	}
}

func TestRoundsStartWithTheGameAndRepeatOnTheirOwn(t *testing.T) {
	s, repo, admission, owner, players := setup(t)
	ctx := context.Background()
	clock := time.Date(2030, 1, 1, 12, 0, 0, 0, time.UTC)
	s.Now = func() time.Time { return clock }
	if _, err := s.AddMissions(ctx, owner, []string{"Task"}); err != nil {
		t.Fatal(err)
	}
	joinPlayers(t, s, admission, players)
	if err := s.SetRounds(ctx, owner, intp(20), true, true, false); err != nil {
		t.Fatal(err)
	}
	repo.PhotographJoined(owner.GameID)
	if err := s.Transition(ctx, owner, "start"); err != nil {
		t.Fatal(err)
	}
	g, _ := repo.Get(ctx, owner.GameID)
	if g.Rounds.Number != 1 || g.Rounds.EndsAt == nil || !g.Rounds.EndsAt.Equal(clock.Add(20*time.Minute)) {
		t.Fatalf("round 1 did not start with the game: %+v", g.Rounds)
	}
	joined, _ := s.Login(ctx, admission.Game.InvitationCode, players[0].Code, "player")
	pa, _, _ := s.Authorize(ctx, joined.Token)
	for who, view := range map[string]models.GameView{"organizer": services.View(g, owner), "player": services.View(g, pa)} {
		if view.Round == nil || view.Round.Number != 1 || !view.Round.EndsAt.Equal(clock.Add(20*time.Minute)) || view.Round.RemainingSeconds < 0 {
			t.Fatalf("%s round view: %+v", who, view.Round)
		}
	}

	// Nobody does anything: a sweep, a read and a restarted server keep it going.
	clock = clock.Add(20 * time.Minute)
	s.SweepTimers(ctx)
	if g, _ = repo.Get(ctx, owner.GameID); g.Rounds.Number != 2 || !g.Rounds.EndsAt.Equal(clock.Add(20*time.Minute)) {
		t.Fatalf("round 2: %+v", g.Rounds)
	}
	clock = clock.Add(20 * time.Minute)
	if _, _, err := s.Authorize(ctx, joined.Token); err != nil {
		t.Fatal(err)
	}
	if g, _ = repo.Get(ctx, owner.GameID); g.Rounds.Number != 3 {
		t.Fatalf("a read did not end the round: %+v", g.Rounds)
	}
	restarted := services.NewGameService(repo)
	restarted.Now = func() time.Time { return clock }
	clock = clock.Add(20 * time.Minute)
	restarted.SweepTimers(ctx)
	if g, _ = repo.Get(ctx, owner.GameID); g.Rounds.Number != 4 || g.Status != "active" {
		t.Fatalf("round 4 after a restart: %+v", g.Rounds)
	}
}

func TestRoundEndEffectsInEveryModeAndCombination(t *testing.T) {
	modes := map[string]func(*models.Game){
		"circle": nil,
		"random": func(g *models.Game) { g.TargetMode = models.TargetsRandom },
		"team": func(g *models.Game) {
			g.Mode, g.Teams = models.ModeTeam, []models.Team{{ID: "a", Name: "A"}, {ID: "b", Name: "B"}}
			for i := range g.Players {
				g.Players[i].TeamID = []string{"a", "b"}[i%2]
			}
		},
	}
	for mode, edit := range modes {
		for _, targets := range []bool{false, true} {
			for _, missions := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s/targets=%v/missions=%v", mode, targets, missions), func(t *testing.T) {
					ctx := context.Background()
					e := roundGame(t, 6, edit)
					e.setRounds(intp(10), targets, missions)
					before := e.game()
					// An unanswered report, still valid at the round end.
					claim, err := e.s.ReportElimination(ctx, e.a[0], before.Players[0].VictimID)
					if err != nil {
						t.Fatal(err)
					}
					e.now = e.now.Add(10 * time.Minute)
					e.s.SweepTimers(ctx)
					g := e.game()

					if g.Rounds.Number != 2 || g.Status != "active" {
						t.Fatalf("round did not roll over: %+v", g.Rounds)
					}
					if g.Eliminations[0].Status != "cancelled" {
						t.Fatalf("report status = %q, want cancelled", g.Eliminations[0].Status)
					}
					victim := e.a[0]
					for _, a := range e.a {
						if a.PlayerID == before.Players[0].VictimID {
							victim = a
						}
					}
					if err := e.s.RespondElimination(ctx, victim, claim.ID, true); !errors.Is(err, services.ErrElimination) {
						t.Fatalf("late answer: %v", err)
					}

					changedTargets, changedMissions := 0, 0
					for i, p := range g.Players {
						if p.VictimID != before.Players[i].VictimID {
							changedTargets++
						}
						if p.Mission != before.Players[i].Mission {
							changedMissions++
						}
						if p.VictimID == "" || p.VictimID == p.ID {
							t.Fatalf("player %d has target %q", i, p.VictimID)
						}
						if mode == "team" {
							for _, other := range g.Players {
								if other.ID == p.VictimID && other.TeamID == p.TeamID {
									t.Fatalf("player %d hunts a teammate", i)
								}
							}
						}
						notified := p.AssignmentChangedAt != nil
						if notified != (targets || missions) {
							t.Fatalf("player %d notice = %v, effects chosen = %v", i, notified, targets || missions)
						}
					}
					if !targets && changedTargets != 0 {
						t.Fatalf("%d targets changed without the choice", changedTargets)
					}
					if !missions && changedMissions != 0 {
						t.Fatalf("%d missions changed without the choice", changedMissions)
					}
					if targets && changedTargets == 0 {
						t.Fatal("no target changed although the targets were reshuffled")
					}
					if missions {
						seen := map[string]bool{}
						for _, p := range g.Players {
							seen[p.Mission] = true
						}
						if len(seen) != 6 {
							t.Fatalf("six players and six missions must all differ, got %v", missionsOf(g))
						}
					}
				})
			}
		}
	}
}

func TestRoundEndExactlyOnceUnderConcurrentSweepsAndReads(t *testing.T) {
	e := roundGame(t, 6, nil)
	ctx := context.Background()
	e.setRounds(intp(10), true, true)
	due := e.now.Add(10 * time.Minute)
	e.now = due
	// Two server instances on the same database, sweeping and serving reads at once.
	other := services.NewGameService(e.repo)
	other.Now = func() time.Time { return e.now }
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			switch i % 4 {
			case 0:
				e.s.SweepTimers(ctx)
			case 1:
				other.SweepTimers(ctx)
			case 2:
				_, _ = e.s.Board(ctx, e.owner.GameID)
			default:
				_, _ = other.Board(ctx, e.owner.GameID)
			}
		}(i)
	}
	wg.Wait()
	g := e.game()
	if g.Rounds.Number != 2 || !g.Rounds.EndsAt.Equal(due.Add(10*time.Minute)) {
		t.Fatalf("round ended more or less than once: %+v", g.Rounds)
	}
}

func TestRoundCatchUpAfterDowntimeAppliesOneRoundEnd(t *testing.T) {
	ctx := context.Background()
	e := roundGame(t, 6, nil)
	e.setRounds(intp(10), true, false)
	e.now = e.now.Add(55 * time.Minute) // five and a half rounds
	e.s.SweepTimers(ctx)
	g := e.game()
	if g.Rounds.Number != 2 || !g.Rounds.EndsAt.Equal(e.now.Add(10*time.Minute)) {
		t.Fatalf("one round end, then a fresh round from now: %+v", g.Rounds)
	}
	revision := g.Revision
	e.s.SweepTimers(ctx)
	if e.game().Revision != revision {
		t.Fatal("the same round ended twice")
	}
}

func TestGameTimerWinsWhenBothAreDue(t *testing.T) {
	ctx := context.Background()
	e := roundGame(t, 6, nil)
	e.setRounds(intp(10), true, true)
	due := e.now.Add(10 * time.Minute)
	repoGame := e.repo.Games[e.owner.GameID]
	repoGame.Timer = &models.Timer{DurationMinutes: 10, EndsAt: &due}
	e.now = due
	e.s.SweepTimers(ctx)
	g := e.game()
	if g.Status != "ended" || g.EndReason != "timer" {
		t.Fatalf("game not ended by the timer: %q %q", g.Status, g.EndReason)
	}
	if g.Rounds.Number != 1 {
		t.Fatalf("a round ended as well: %+v", g.Rounds)
	}
	for _, p := range g.Players {
		if p.AssignmentChangedAt != nil {
			t.Fatal("players were reshuffled although the game was over")
		}
	}
	if v := services.View(g, e.owner); v.Round != nil {
		t.Fatalf("an ended game still shows a round: %+v", v.Round)
	}
}

func TestGamesWithoutRoundsAreUnchanged(t *testing.T) {
	ctx := context.Background()
	e := roundGame(t, 6, nil)
	claim, err := e.s.ReportElimination(ctx, e.a[0], e.game().Players[0].VictimID)
	if err != nil {
		t.Fatal(err)
	}
	g := e.game()
	before, revision := victimsOf(g), g.Revision
	e.now = e.now.Add(24 * time.Hour)
	e.s.SweepTimers(ctx)
	g = e.game()
	if g.Revision != revision || g.Rounds != nil || g.Eliminations[0].Status != "pending" || g.Eliminations[0].ID != claim.ID {
		t.Fatalf("a game without rounds changed: %+v", g.Rounds)
	}
	view := services.View(g, e.owner)
	if view.Round != nil || view.Rounds == nil || view.Rounds.Minutes != nil || view.Rounds.ReshuffleTargets || view.Rounds.ReshuffleMissions {
		t.Fatalf("views of a game without rounds: %+v %+v", view.Round, view.Rounds)
	}
	for i, v := range victimsOf(g) {
		if v != before[i] {
			t.Fatal("targets changed")
		}
	}
	if board := services.BuildBoard(g, e.now); board.Round != nil {
		t.Fatalf("board round = %+v", board.Round)
	}
}

func TestRoundSettingsChangedDuringTheGame(t *testing.T) {
	ctx := context.Background()
	e := roundGame(t, 6, nil)

	// Turning rounds on during the game starts a round now.
	e.setRounds(intp(10), true, false)
	g := e.game()
	first := e.now.Add(10 * time.Minute)
	if g.Rounds.Number != 1 || !g.Rounds.EndsAt.Equal(first) {
		t.Fatalf("round did not start now: %+v", g.Rounds)
	}

	// A new length waits for the next round; the choices are read at the end.
	e.now = e.now.Add(3 * time.Minute)
	e.setRounds(intp(30), false, true)
	g = e.game()
	if *g.Rounds.Minutes != 30 || g.Rounds.Number != 1 || !g.Rounds.EndsAt.Equal(first) {
		t.Fatalf("the running round was touched: %+v", g.Rounds)
	}
	targetsBefore, missionsBefore := victimsOf(g), missionsOf(g)
	e.now = first
	e.s.SweepTimers(ctx)
	g = e.game()
	if g.Rounds.Number != 2 || !g.Rounds.EndsAt.Equal(first.Add(30*time.Minute)) {
		t.Fatalf("round 2 has the wrong length: %+v", g.Rounds)
	}
	for i, v := range victimsOf(g) {
		if v != targetsBefore[i] {
			t.Fatal("targets were reshuffled although only missions were chosen at the end")
		}
	}
	changed := false
	for i, m := range missionsOf(g) {
		changed = changed || m != missionsBefore[i]
	}
	if !changed {
		t.Fatal("missions were not reshuffled")
	}

	// Turning rounds off stops the clock; on again starts a new round, numbered on.
	e.setRounds(nil, false, false)
	g = e.game()
	if g.Rounds.EndsAt != nil || services.View(g, e.owner).Round != nil {
		t.Fatalf("clock still running: %+v", g.Rounds)
	}
	revision := g.Revision
	e.now = e.now.Add(48 * time.Hour)
	e.s.SweepTimers(ctx)
	if e.game().Revision != revision {
		t.Fatal("a stopped clock ended a round")
	}
	e.setRounds(intp(5), false, false)
	if g = e.game(); g.Rounds.Number != 3 || !g.Rounds.EndsAt.Equal(e.now.Add(5*time.Minute)) {
		t.Fatalf("restarted clock: %+v", g.Rounds)
	}
}

func TestRoundEndSkipsEffectsThatCannotBeApplied(t *testing.T) {
	ctx := context.Background()
	e := roundGame(t, 6, func(g *models.Game) {
		for i := range g.Missions {
			g.Missions[i].Enabled = false
		}
	})
	e.setRounds(intp(10), true, true)
	missions := missionsOf(e.game())
	e.now = e.now.Add(10 * time.Minute)
	e.s.SweepTimers(ctx)
	g := e.game()
	if g.Rounds.Number != 2 {
		t.Fatalf("the round did not roll over: %+v", g.Rounds)
	}
	for i, m := range missionsOf(g) {
		if m != missions[i] {
			t.Fatal("a mission changed although none is enabled")
		}
	}
	if g.Players[0].AssignmentChangedAt == nil {
		t.Fatal("the targets were reshuffled, so players get the notice")
	}

	// Fewer than two living players: nothing to reshuffle, and no crash.
	e = roundGame(t, 3, func(g *models.Game) {
		out := time.Now().UTC()
		g.Players[1].EliminatedAt, g.Players[2].EliminatedAt = &out, &out
		g.Players[0].VictimID = ""
	})
	e.setRounds(intp(10), true, false)
	e.now = e.now.Add(10 * time.Minute)
	e.s.SweepTimers(ctx)
	if g = e.game(); g.Rounds.Number != 2 || g.Players[0].AssignmentChangedAt != nil || g.Players[0].VictimID != "" {
		t.Fatalf("one living player: %+v", g.Rounds)
	}
}

func TestBoardShowsOnlyTheRoundAndItsDigestIgnoresTheTick(t *testing.T) {
	e := roundGame(t, 6, nil)
	e.setRounds(intp(10), true, true)
	g := e.game()
	board := services.BuildBoard(g, e.now)
	if board.Round == nil || board.Round.Number != 1 || board.Round.RemainingSeconds != 600 || !board.Round.EndsAt.Equal(e.now.Add(10*time.Minute)) {
		t.Fatalf("board round: %+v", board.Round)
	}
	data, _ := json.Marshal(board)
	var keys struct {
		Round map[string]any `json:"round"`
	}
	if err := json.Unmarshal(data, &keys); err != nil || len(keys.Round) != 3 {
		t.Fatalf("the board round must carry only number, endsAt and remainingSeconds: %s", data)
	}
	if later := services.BuildBoard(g, e.now.Add(4*time.Minute)); later.Round.RemainingSeconds != 360 {
		t.Fatalf("remaining time does not tick: %+v", later.Round)
	}
	digest := services.BoardDigest(g)
	if services.BoardDigest(e.game()) != digest {
		t.Fatal("the digest is not stable")
	}
	g.Rounds.Number++
	if services.BoardDigest(g) == digest {
		t.Fatal("the digest ignores a new round number")
	}
	g = e.game()
	later := g.Rounds.EndsAt.Add(time.Minute)
	g.Rounds.EndsAt = &later
	if services.BoardDigest(g) == digest {
		t.Fatal("the digest ignores a new deadline")
	}
}
