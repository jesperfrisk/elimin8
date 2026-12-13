package services_test

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

// rouletteGame is an active game of count players with 10-minute rounds and
// Russian roulette on. hit decides every shot; the number of draws is counted.
func rouletteGame(t *testing.T, count int, hit func() bool, edit func(*models.Game)) (*roundEnv, *int) {
	t.Helper()
	e := roundGame(t, count, edit)
	draws := 0
	var mu sync.Mutex
	e.s.Shoot = func() bool {
		mu.Lock()
		defer mu.Unlock()
		draws++
		return hit()
	}
	if err := e.s.SetRounds(context.Background(), e.owner, intp(10), false, false, true); err != nil {
		t.Fatal(err)
	}
	return e, &draws
}

func always(v bool) func() bool { return func() bool { return v } }

// at moves the clock and lets the sweep catch up, as the server does.
func (e *roundEnv) at(when time.Time) *models.Game {
	e.t.Helper()
	e.now = when
	e.s.SweepTimers(context.Background())
	return e.game()
}

func (e *roundEnv) roundEnd() time.Time { return *e.game().Rounds.EndsAt }

func shooters(g *models.Game) []string {
	var ids []string
	for _, s := range g.Roulette.Shots {
		ids = append(ids, s.PlayerID)
	}
	sort.Strings(ids)
	return ids
}

func boardJSON(t *testing.T, g *models.Game, now time.Time) string {
	t.Helper()
	data, err := json.Marshal(services.BuildBoard(g, now))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestRouletteParticipantsAndPausedHunt(t *testing.T) {
	ctx := context.Background()
	e, _ := rouletteGame(t, 6, always(false), func(g *models.Game) {
		// A kill confirmed before this round does not count.
		before := time.Date(2029, 12, 31, 0, 0, 0, 0, time.UTC)
		g.Eliminations = append(g.Eliminations, models.Elimination{ID: "old", KillerID: "4", VictimID: "x", Status: "accepted", CreatedAt: before, ResolvedAt: &before})
	})
	end := e.roundEnd()
	e.now = end.Add(-time.Minute)
	// 0 kills 1 in this round: exempt. 2's report is still pending and 3's was
	// declined: not exempt.
	claim, err := e.s.ReportElimination(ctx, e.a[0], "1")
	if err != nil {
		t.Fatal(err)
	}
	if err = e.s.RespondElimination(ctx, e.a[1], claim.ID, true); err != nil {
		t.Fatal(err)
	}
	if _, err = e.s.ReportElimination(ctx, e.a[2], "3"); err != nil {
		t.Fatal(err)
	}
	declined, _ := e.s.ReportElimination(ctx, e.a[3], "4")
	if err = e.s.RespondElimination(ctx, e.a[4], declined.ID, false); err != nil {
		t.Fatal(err)
	}

	g := e.at(end)
	if got := strings.Join(shooters(g), ","); got != "2,3,4,5" {
		t.Fatalf("participants %s, want 2,3,4,5", got)
	}
	if g.Rounds.EndsAt != nil || services.View(g, e.owner).Round != nil {
		t.Fatal("the round clock runs during the show")
	}
	for _, c := range g.Eliminations {
		if c.Status == "pending" {
			t.Fatal("a report survived the round end")
		}
	}
	for _, a := range []models.Access{e.owner, e.a[2]} {
		if !services.View(g, a).HuntPaused {
			t.Fatal("huntPaused missing")
		}
	}
	if _, err = e.s.ReportElimination(ctx, e.a[2], "3"); !errors.Is(err, services.ErrHuntPaused) {
		t.Fatalf("report during the show: %v", err)
	}
	if err = e.s.RerollPlayer(ctx, e.owner, "2"); !errors.Is(err, services.ErrHuntPaused) {
		t.Fatalf("reroll during the show: %v", err)
	}
	if err = e.s.RerollAll(ctx, e.owner); !errors.Is(err, services.ErrHuntPaused) {
		t.Fatalf("reroll all during the show: %v", err)
	}
	// Timeline: 8 s intro, then one shot every 4 s.
	for i, s := range g.Roulette.Shots {
		if want := end.Add(time.Duration(8+4*(i+1)) * time.Second); !s.DueAt.Equal(want) {
			t.Fatalf("shot %d due %v, want %v", i, s.DueAt, want)
		}
	}
}

func TestRouletteNeverRevealsAShotEarly(t *testing.T) {
	e, draws := rouletteGame(t, 4, always(true), nil)
	end := e.roundEnd()
	g := e.at(end.Add(11 * time.Second))
	if *draws != 0 {
		t.Fatalf("%d shots drawn before the first was due", *draws)
	}
	first := g.Roulette.Shots[0]
	me := services.View(g, models.Access{GameID: g.ID, PlayerID: first.PlayerID}).Me
	if me.Roulette == nil || me.Roulette.Outcome != models.ShotPending || !me.Roulette.DueAt.Equal(first.DueAt) {
		t.Fatalf("me.roulette before the shot: %+v", me.Roulette)
	}
	if strings.Contains(boardJSON(t, g, e.now), "bang") || strings.Contains(boardJSON(t, g, e.now), "click") {
		t.Fatal("the board shows an outcome before it is due")
	}
	other := services.View(g, models.Access{GameID: g.ID, PlayerID: g.Roulette.Shots[1].PlayerID})
	data, _ := json.Marshal(other)
	if strings.Contains(string(data), "bang") || strings.Contains(string(data), `"roulette":{"dueAt":"`+first.DueAt.Format(time.RFC3339)) {
		t.Fatalf("another player's view knows the first shot: %s", data)
	}

	g = e.at(first.DueAt)
	if *draws != 1 || g.Roulette.Shots[0].Outcome != models.ShotBang || g.Roulette.Shots[1].Outcome != "" {
		t.Fatalf("after the first shot: %d draws, %+v", *draws, g.Roulette.Shots)
	}
	board := services.BuildBoard(g, e.now)
	if board.Roulette.Shots[0].Outcome != "bang" || board.Roulette.Shots[1].Outcome != "pending" || board.Roulette.Shots[0].Player.ID != first.PlayerID {
		t.Fatalf("board after the first shot: %+v", board.Roulette.Shots)
	}
	if !board.Roulette.ServerNow.Equal(e.now) || board.Roulette.IntroSeconds != 8 || board.Roulette.SecondsPerShot != 4 || board.Roulette.Total != 4 {
		t.Fatalf("board roulette: %+v", board.Roulette)
	}
	if services.BoardDigest(g) != services.BoardDigest(g) {
		t.Fatal("unstable digest")
	}
	victim := services.View(g, models.Access{GameID: g.ID, PlayerID: first.PlayerID}).Me
	if victim.EliminatedBy != "roulette" || victim.RemovedByOrganizer || victim.Roulette.Outcome != "bang" {
		t.Fatalf("victim's view: %+v", victim)
	}
}

func TestRouletteDarkBoardNamesNobody(t *testing.T) {
	dark := true
	e, _ := rouletteGame(t, 4, always(false), func(g *models.Game) {
		g.Blackout = &models.Blackout{Override: &dark, Style: models.BlackoutCounts}
	})
	g := e.at(e.roundEnd().Add(20 * time.Second))
	body := boardJSON(t, g, e.now)
	if !strings.Contains(body, `"roulette":{`) || !strings.Contains(body, `"outcome":"click"`) {
		t.Fatalf("no show on the dark board: %s", body)
	}
	for _, p := range g.Players {
		if strings.Contains(body, `"`+p.ID+`"`) || strings.Contains(body, p.Name) {
			t.Fatalf("the dark board names %s: %s", p.ID, body)
		}
	}
}

func TestRouletteStopsAtTheLastSurvivor(t *testing.T) {
	e, draws := rouletteGame(t, 3, always(true), nil)
	// Long after the show: every overdue shot is applied in order.
	g := e.at(e.roundEnd().Add(time.Hour))
	if g.Status != "ended" || g.WinnerID == "" || *draws != 2 {
		t.Fatalf("status %s, winner %q, %d draws", g.Status, g.WinnerID, *draws)
	}
	outcomes := []string{}
	for _, s := range g.Roulette.Shots {
		outcomes = append(outcomes, s.Outcome)
		if s.PlayerID == g.WinnerID && s.Outcome != models.ShotSkipped {
			t.Fatal("the winner was shot")
		}
	}
	if strings.Join(outcomes, ",") != "bang,bang,skipped" || g.Roulette.FinishedAt == nil {
		t.Fatalf("outcomes %v", outcomes)
	}
	result, err := services.ResultOf(g)
	if err != nil {
		t.Fatal(err)
	}
	recap, err := services.RecapOf(g)
	if err != nil {
		t.Fatal(err)
	}
	roulette := 0
	for _, ev := range recap.Timeline {
		if ev.Roulette && !ev.ByOrganizer {
			roulette++
		}
	}
	if roulette != 2 || recap.Summary.Eliminations != 0 {
		t.Fatalf("recap: %d roulette deaths, %d kills", roulette, recap.Summary.Eliminations)
	}
	for _, s := range result.Standings {
		if s.Kills != 0 {
			t.Fatal("a roulette death credited a kill")
		}
	}
}

func TestRouletteInTeamAndRandomGames(t *testing.T) {
	for _, random := range []bool{false, true} {
		e, _ := rouletteGame(t, 6, always(true), func(g *models.Game) {
			g.Mode = models.ModeTeam
			g.Teams = []models.Team{{ID: "a", Name: "A"}, {ID: "b", Name: "B"}}
			for i := range g.Players {
				g.Players[i].TeamID = []string{"a", "b"}[i%2]
				g.Players[i].VictimID = g.Players[(i+1)%6].ID // alternates teams
			}
			if random {
				g.TargetMode = models.TargetsRandom
			}
		})
		end := e.roundEnd()
		g := e.at(end.Add(16 * time.Second)) // two shots
		if g.Status != "active" {
			t.Fatal("ended after two hits of six")
		}
		for i := range g.Players {
			if p := &g.Players[i]; p.EliminatedAt == nil {
				v := playerOf(g, p.VictimID)
				if v == nil || v.EliminatedAt != nil || v.TeamID == p.TeamID {
					t.Fatalf("random=%v: %s has a bad target after a hit", random, p.ID)
				}
			}
		}
		g = e.at(end.Add(time.Hour))
		if g.Status != "ended" || g.WinnerKind != "team" {
			t.Fatalf("random=%v: %s %s", random, g.Status, g.WinnerKind)
		}
		team := ""
		for _, p := range g.Players {
			if p.EliminatedAt == nil {
				if team != "" && p.TeamID != team {
					t.Fatal("two teams survived")
				}
				team = p.TeamID
			}
		}
	}
}

func playerOf(g *models.Game, id string) *models.Player {
	for i := range g.Players {
		if g.Players[i].ID == id {
			return &g.Players[i]
		}
	}
	return nil
}

func TestRouletteThenTheNextRound(t *testing.T) {
	e, _ := rouletteGame(t, 4, always(false), nil)
	e.setRoundsWithRoulette(true, true)
	end := e.roundEnd()
	before := victimsOf(e.game())
	g := e.at(end.Add(23 * time.Second)) // after three of four shots
	if g.Rounds.EndsAt != nil || victimsOf(g)[0] != before[0] {
		t.Fatal("the round end went on before the show was over")
	}
	last := end.Add(24 * time.Second)
	g = e.at(last)
	if g.Roulette.FinishedAt == nil || !g.Roulette.FinishedAt.Equal(last) {
		t.Fatalf("finished %v", g.Roulette.FinishedAt)
	}
	if g.Rounds.Number != 2 || !g.Rounds.EndsAt.Equal(last.Add(10*time.Minute)) || !g.Rounds.StartedAt.Equal(last) {
		t.Fatalf("next round %d %v", g.Rounds.Number, g.Rounds.EndsAt)
	}
	if services.View(g, e.owner).HuntPaused || g.Players[0].AssignmentChangedAt == nil {
		t.Fatal("the reshuffle after the show is missing")
	}
	if services.BuildBoard(g, last.Add(9*time.Second)).Roulette == nil || services.BuildBoard(g, last.Add(10*time.Second)).Roulette != nil {
		t.Fatal("the grace after the show is wrong")
	}
	if _, err := e.s.ReportElimination(context.Background(), e.a[0], g.Players[0].VictimID); err != nil {
		t.Fatalf("the hunt did not resume: %v", err)
	}
}

func (e *roundEnv) setRoundsWithRoulette(targets, roulette bool) {
	e.t.Helper()
	if err := e.s.SetRounds(context.Background(), e.owner, intp(10), targets, false, roulette); err != nil {
		e.t.Fatal(err)
	}
}

func TestRouletteLeavingAndSettingsDuringTheShow(t *testing.T) {
	ctx := context.Background()
	e, draws := rouletteGame(t, 5, always(false), nil)
	end := e.roundEnd()
	g := e.at(end.Add(time.Second))
	order := g.Roulette.Shots
	// The last two in line leave: one withdraws, the organizer removes one.
	r, err := e.s.RequestWithdrawal(ctx, models.Access{GameID: g.ID, PlayerID: order[3].PlayerID})
	if err != nil {
		t.Fatal(err)
	}
	if err = e.s.ConfirmWithdrawal(ctx, models.Access{GameID: g.ID, PlayerID: order[3].PlayerID}, r.Token); err != nil {
		t.Fatal(err)
	}
	if err = e.s.RemovePlayer(ctx, e.owner, order[4].PlayerID); err != nil {
		t.Fatal(err)
	}
	// Roulette off and rounds off during the show: the show goes on, and no
	// round follows it.
	if err = e.s.SetRounds(ctx, e.owner, nil, false, false, false); err != nil {
		t.Fatal(err)
	}
	if g = e.game(); g.Rounds.EndsAt != nil || g.Roulette.FinishedAt != nil {
		t.Fatal("settings stopped the show or started a round")
	}
	g = e.at(end.Add(time.Hour))
	got := []string{}
	for _, s := range g.Roulette.Shots {
		got = append(got, s.Outcome)
	}
	if strings.Join(got, ",") != "click,click,click,skipped,skipped" || *draws != 3 {
		t.Fatalf("outcomes %v, %d draws", got, *draws)
	}
	if g.Rounds.EndsAt != nil || services.View(g, e.owner).HuntPaused {
		t.Fatal("a round started after the show with rounds off")
	}

	// Rounds back on, roulette off: the next round end has no show.
	if err = e.s.SetRounds(ctx, e.owner, intp(10), false, false, false); err != nil {
		t.Fatal(err)
	}
	id := g.Roulette.ID
	g = e.at(*e.game().Rounds.EndsAt)
	if g.Roulette.ID != id || g.Rounds.EndsAt == nil {
		t.Fatal("a show ran with roulette off")
	}
}

func TestRouletteSwitchedOffDuringTheShowAppliesNextRound(t *testing.T) {
	e, _ := rouletteGame(t, 4, always(false), nil)
	g := e.at(e.roundEnd())
	id := g.Roulette.ID
	e.setRoundsWithRoulette(false, false)
	g = e.at(e.now.Add(time.Hour))
	if g.Roulette.ID != id || g.Roulette.FinishedAt == nil {
		t.Fatal("the running show did not finish")
	}
	g = e.at(*g.Rounds.EndsAt)
	if g.Roulette.ID != id {
		t.Fatal("roulette ran after it was switched off")
	}
}

func TestRouletteWithNobodyToShoot(t *testing.T) {
	// Everybody has a kill this round: no show, the next round starts.
	e, _ := rouletteGame(t, 3, always(true), nil)
	g := e.game()
	for i := range g.Players {
		at := e.now
		g.Eliminations = append(g.Eliminations, models.Elimination{ID: g.Players[i].ID, KillerID: g.Players[i].ID, Status: "accepted", CreatedAt: at, ResolvedAt: &at})
	}
	e.repo.Games[g.ID] = g
	end := e.roundEnd()
	g = e.at(end)
	if g.Roulette != nil || g.Rounds.Number != 2 || !g.Rounds.EndsAt.Equal(end.Add(10*time.Minute)) {
		t.Fatalf("no participants: roulette %v, round %d", g.Roulette, g.Rounds.Number)
	}
}

func TestRouletteTimerEndsTheShow(t *testing.T) {
	e, draws := rouletteGame(t, 4, always(false), nil)
	end := e.roundEnd()
	g := e.game()
	timerEnd := end.Add(14 * time.Second) // after the first shot only
	g.Timer = &models.Timer{DurationMinutes: 30, EndsAt: &timerEnd}
	e.repo.Games[g.ID] = g
	e.at(end.Add(12 * time.Second))
	g = e.at(end.Add(time.Hour))
	if g.Status != "ended" || g.Roulette.FinishedAt == nil || *draws != 1 {
		t.Fatalf("%s, finished %v, %d draws", g.Status, g.Roulette.FinishedAt, *draws)
	}
	for _, s := range g.Roulette.Shots[1:] {
		if s.Outcome != models.ShotSkipped {
			t.Fatalf("after the timer: %+v", g.Roulette.Shots)
		}
	}
}

// Many sweeps and reads at once, and a second server on the same database:
// every shot is applied exactly once. A writer that loses a revision race draws
// again on its retry; the lost draw was never saved or shown.
func TestRouletteShotsApplyExactlyOnce(t *testing.T) {
	for run := 0; run < 20; run++ {
		e, _ := rouletteGame(t, 8, always(true), nil)
		end := e.roundEnd()
		e.now = end.Add(time.Hour)
		other := services.NewGameService(e.repo)
		other.Now, other.Shoot = e.s.Now, e.s.Shoot
		var wg sync.WaitGroup
		for i := 0; i < 20; i++ {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				s := e.s
				if i%2 == 1 {
					s = other
				}
				if i%3 == 0 {
					_, _ = s.Board(context.Background(), e.owner.GameID)
				} else {
					s.SweepTimers(context.Background())
				}
			}(i)
		}
		wg.Wait()
		g := e.game()
		outcomes := map[string]int{}
		for _, shot := range g.Roulette.Shots {
			outcomes[shot.Outcome]++
		}
		dead := 0
		for _, p := range g.Players {
			if p.EliminatedAt != nil {
				dead++
			}
		}
		if outcomes["bang"] != 7 || outcomes["skipped"] != 1 || dead != 7 || g.Status != "ended" {
			t.Fatalf("outcomes %v, %d dead, %s", outcomes, dead, g.Status)
		}
	}
}

func TestRouletteSettingIsOrganizerOnly(t *testing.T) {
	e, _ := rouletteGame(t, 3, always(false), nil)
	if !services.View(e.game(), e.owner).Rounds.Roulette {
		t.Fatal("rounds.roulette missing for the organizer")
	}
	data, _ := json.Marshal(services.View(e.game(), e.a[0]))
	if strings.Contains(string(data), `"rounds"`) {
		t.Fatalf("a player sees the settings: %s", data)
	}
}

// #178: a living player learns, on their own view only, whether they still
// need a kill this round to stay out of the roulette.
func TestRouletteSafeOnTheOwnView(t *testing.T) {
	ctx := context.Background()
	e, _ := rouletteGame(t, 4, always(false), func(g *models.Game) {
		before := time.Date(2029, 12, 31, 0, 0, 0, 0, time.UTC) // a kill in an earlier round
		g.Eliminations = append(g.Eliminations, models.Elimination{ID: "old", KillerID: "2", VictimID: "x", Status: "accepted", CreatedAt: before, ResolvedAt: &before})
	})
	safe := func(i int) *bool { return services.View(e.game(), e.a[i]).Me.RouletteSafe }
	if s := safe(2); s == nil || *s {
		t.Fatalf("before any kill this round: %v", s)
	}
	claim, _ := e.s.ReportElimination(ctx, e.a[0], "1")
	if err := e.s.RespondElimination(ctx, e.a[1], claim.ID, true); err != nil {
		t.Fatal(err)
	}
	if s := safe(0); s == nil || !*s {
		t.Fatal("the killer is not safe")
	}
	if safe(1) != nil {
		t.Fatal("an eliminated player is told")
	}
	data, _ := json.Marshal(services.View(e.game(), e.owner))
	if strings.Contains(string(data), "rouletteSafe") {
		t.Fatal("the organizer's list carries it")
	}
	data, _ = json.Marshal(services.View(e.game(), e.a[2]))
	if strings.Count(string(data), "rouletteSafe") != 1 {
		t.Fatalf("a player sees others' status: %s", data)
	}
	// The next round starts over; during the show and without roulette there is nothing.
	e.at(e.roundEnd())
	if safe(0) != nil {
		t.Fatal("set during the show")
	}
	g := e.at(e.now.Add(time.Hour))
	if s := services.View(g, e.a[0]).Me.RouletteSafe; s == nil || *s {
		t.Fatal("a kill from the last round still counts")
	}
	e.setRoundsWithRoulette(false, false)
	if safe(0) != nil {
		t.Fatal("set without roulette")
	}
}
