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

var rerollOrganizer = models.Access{GameID: "reroll-game"}

// rerollGame is an active game whose circle is player 0 -> 1 -> ... -> n-1 -> 0.
// teams (optional, one entry per player) turns it into a team game.
func rerollGame(t *testing.T, n int, teams []string) (*services.GameService, *testutil.Memory) {
	t.Helper()
	now := time.Now().UTC()
	g := &models.Game{ID: "reroll-game", Status: "active", Revision: 1, StartedAt: &now}
	for i := 1; i <= 5; i++ {
		g.Missions = append(g.Missions, models.LobbyMission{ID: fmt.Sprint(i), Text: fmt.Sprintf("Mission %d", i), Enabled: true})
	}
	if teams != nil {
		g.Mode = models.ModeTeam
		for _, id := range teams {
			if !hasTeam(g, id) {
				g.Teams = append(g.Teams, models.Team{ID: id, Name: "Team " + id})
			}
		}
	}
	for i := 0; i < n; i++ {
		p := models.Player{ID: fmt.Sprint(i), Name: fmt.Sprintf("Player %d", i), Number: i + 1, Included: true, JoinedAt: &now,
			Mission: fmt.Sprintf("Old mission %d", i), VictimID: fmt.Sprint((i + 1) % n)}
		if teams != nil {
			p.TeamID = teams[i]
		}
		g.Players = append(g.Players, p)
	}
	repo := testutil.NewMemory()
	if err := repo.Insert(context.Background(), g); err != nil {
		t.Fatal(err)
	}
	return services.NewGameService(repo), repo
}

func hasTeam(g *models.Game, id string) bool {
	for _, tm := range g.Teams {
		if tm.ID == id {
			return true
		}
	}
	return false
}

func load(t *testing.T, repo *testutil.Memory) *models.Game {
	t.Helper()
	g, err := repo.Get(context.Background(), "reroll-game")
	if err != nil {
		t.Fatal(err)
	}
	return g
}

// store overwrites the persisted game (the in-memory repo clones on Get).
func store(t *testing.T, repo *testutil.Memory, g *models.Game) {
	t.Helper()
	repo.Games[g.ID] = g
}

func victims(g *models.Game) map[string]string {
	m := map[string]string{}
	for _, p := range g.Players {
		m[p.ID] = p.VictimID
	}
	return m
}

// assertOneCycle fails unless the living victims form one cycle in which each
// player has one hunter, and (when teamSafe) nobody hunts a teammate.
func assertOneCycle(t *testing.T, g *models.Game, teamSafe bool) {
	t.Helper()
	byID := map[string]models.Player{}
	hunters := map[string]int{}
	first := ""
	for _, p := range g.Players {
		if p.EliminatedAt == nil && p.WithdrawnAt == nil {
			byID[p.ID] = p
			hunters[p.VictimID]++
			if first == "" {
				first = p.ID
			}
		}
	}
	seen := map[string]bool{}
	for id := first; !seen[id]; {
		seen[id] = true
		p, ok := byID[id]
		if !ok || p.VictimID == p.ID {
			t.Fatalf("broken chain at %q", id)
		}
		if teamSafe && p.TeamID == byID[p.VictimID].TeamID {
			t.Fatalf("%s targets teammate %s", p.ID, p.VictimID)
		}
		id = p.VictimID
	}
	if len(seen) != len(byID) {
		t.Fatalf("circle has %d of %d players", len(seen), len(byID))
	}
	for id, c := range hunters {
		if c != 1 {
			t.Fatalf("%s has %d hunters", id, c)
		}
	}
}

func changedMarkers(g *models.Game) map[string]bool {
	m := map[string]bool{}
	for _, p := range g.Players {
		if p.AssignmentChangedAt != nil {
			m[p.ID] = true
		}
	}
	return m
}

func TestRerollPlayerChangesExactlyThreeVictimsAndKeepsTheHunter(t *testing.T) {
	ctx := context.Background()
	for n := 4; n <= 8; n++ {
		for x := 0; x < n; x++ {
			for round := 0; round < 25; round++ {
				s, repo := rerollGame(t, n, nil)
				before := load(t, repo)
				if err := s.RerollPlayer(ctx, rerollOrganizer, fmt.Sprint(x)); err != nil {
					t.Fatalf("n=%d x=%d: %v", n, x, err)
				}
				after := load(t, repo)
				assertOneCycle(t, after, false)
				bv, av := victims(before), victims(after)
				changed := map[string]bool{}
				for id := range bv {
					if bv[id] != av[id] {
						changed[id] = true
					}
				}
				xs := fmt.Sprint(x)
				b := bv[xs]
				if len(changed) != 3 || !changed[xs] || !changed[b] {
					t.Fatalf("n=%d x=%d: changed %v", n, x, changed)
				}
				if av[xs] != bv[b] {
					t.Fatalf("x did not inherit b's old victim: %v", av)
				}
				for id, v := range av {
					if v == xs && bv[id] != v {
						t.Fatalf("x's hunter %s changed", id)
					}
				}
				for i := range after.Players {
					p, old := after.Players[i], before.Players[i]
					if (p.ID == xs) == (p.Mission == old.Mission) {
						t.Fatalf("mission of %s: %q -> %q", p.ID, old.Mission, p.Mission)
					}
					if p.ID == xs && !strings.HasPrefix(p.Mission, "Mission ") {
						t.Fatalf("x mission not from the pool: %q", p.Mission)
					}
				}
				marks := changedMarkers(after)
				if len(marks) != 3 {
					t.Fatalf("markers %v, changed %v", marks, changed)
				}
				for id := range changed {
					if !marks[id] {
						t.Fatalf("%s changed without a marker", id)
					}
				}
				if after.Revision != before.Revision+1 {
					t.Fatal("reroll must be one revision-checked write")
				}
			}
		}
	}
}

func TestRerollPlayerTeamGameKeepsTheCircleTeamSafe(t *testing.T) {
	ctx := context.Background()
	teams := []string{"a", "b", "c", "a", "b", "c", "a", "b", "c"}
	for x := 0; x < len(teams); x++ {
		for round := 0; round < 40; round++ {
			s, repo := rerollGame(t, len(teams), teams)
			before := load(t, repo)
			if err := s.RerollPlayer(ctx, rerollOrganizer, fmt.Sprint(x)); err != nil {
				t.Fatalf("x=%d: %v", x, err)
			}
			after := load(t, repo)
			assertOneCycle(t, after, true)
			changed := 0
			bv, av := victims(before), victims(after)
			for id, v := range bv {
				if av[id] != v {
					changed++
				}
			}
			if changed != 3 {
				t.Fatalf("changed %d victims", changed)
			}
		}
	}
}

func TestRerollPlayerRefusesWhenXAndTheNextVictimShareATeam(t *testing.T) {
	// 0(a)->1(b)->2(a)->3(b): x=0 would target its teammate 2.
	s, repo := rerollGame(t, 4, []string{"a", "b", "a", "b"})
	before := load(t, repo)
	if err := s.RerollPlayer(context.Background(), rerollOrganizer, "0"); !errors.Is(err, services.ErrRerollImpossible) {
		t.Fatalf("got %v, want ErrRerollImpossible", err)
	}
	if after := load(t, repo); after.Revision != before.Revision {
		t.Fatal("refused reroll wrote the game")
	}
}

func TestRerollPlayerRefusals(t *testing.T) {
	ctx := context.Background()
	t.Run("too few living players", func(t *testing.T) {
		s, repo := rerollGame(t, 3, nil)
		if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); !errors.Is(err, services.ErrRerollImpossible) {
			t.Fatalf("got %v", err)
		}
		if load(t, repo).Revision != 1 {
			t.Fatal("wrote the game")
		}
	})
	t.Run("player is not the organizer", func(t *testing.T) {
		s, _ := rerollGame(t, 5, nil)
		if err := s.RerollPlayer(ctx, models.Access{GameID: "reroll-game", PlayerID: "1"}, "0"); !errors.Is(err, services.ErrForbidden) {
			t.Fatalf("got %v", err)
		}
		if err := s.RerollAll(ctx, models.Access{GameID: "reroll-game", PlayerID: "1"}); !errors.Is(err, services.ErrForbidden) {
			t.Fatalf("got %v", err)
		}
	})
	t.Run("game not active", func(t *testing.T) {
		for _, status := range []string{"lobby", "ended"} {
			s, repo := rerollGame(t, 5, nil)
			g := load(t, repo)
			g.Status = status
			store(t, repo, g)
			if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); !errors.Is(err, services.ErrRerollUnavailable) {
				t.Fatalf("%s: got %v", status, err)
			}
			if err := s.RerollAll(ctx, rerollOrganizer); !errors.Is(err, services.ErrRerollUnavailable) {
				t.Fatalf("%s all: got %v", status, err)
			}
		}
	})
	t.Run("eliminated or unknown player", func(t *testing.T) {
		s, repo := rerollGame(t, 6, nil)
		g := load(t, repo)
		now := time.Now()
		g.Players[2].EliminatedAt, g.Players[2].VictimID, g.Players[1].VictimID = &now, "", "3"
		store(t, repo, g)
		if err := s.RerollPlayer(ctx, rerollOrganizer, "2"); !errors.Is(err, services.ErrRerollUnavailable) {
			t.Fatalf("got %v", err)
		}
		if err := s.RerollPlayer(ctx, rerollOrganizer, "nobody"); !errors.Is(err, services.ErrNotFound) {
			t.Fatalf("got %v", err)
		}
	})
}

func TestRerollPendingClaims(t *testing.T) {
	ctx := context.Background()
	player := func(id string) models.Access { return models.Access{GameID: "reroll-game", PlayerID: id} }
	t.Run("claim by the rerolled player blocks, naming who must answer", func(t *testing.T) {
		s, repo := rerollGame(t, 6, nil)
		if _, err := s.ReportElimination(ctx, player("2"), "3"); err != nil {
			t.Fatal(err)
		}
		before := load(t, repo)
		err := s.RerollPlayer(ctx, rerollOrganizer, "2")
		if !errors.Is(err, services.ErrPendingElimination) || err.Error() != "Wait until Player 3 has answered" {
			t.Fatalf("got %v", err)
		}
		if after := load(t, repo); after.Revision != before.Revision {
			t.Fatal("blocked reroll wrote the game")
		}
	})
	t.Run("claim by the victim being moved blocks", func(t *testing.T) {
		s, _ := rerollGame(t, 6, nil)
		if _, err := s.ReportElimination(ctx, player("3"), "4"); err != nil {
			t.Fatal(err)
		}
		if err := s.RerollPlayer(ctx, rerollOrganizer, "2"); !errors.Is(err, services.ErrPendingElimination) {
			t.Fatalf("got %v", err)
		}
	})
	t.Run("claim against the rerolled player by their hunter does not block", func(t *testing.T) {
		s, repo := rerollGame(t, 6, nil)
		if _, err := s.ReportElimination(ctx, player("1"), "2"); err != nil {
			t.Fatal(err)
		}
		if err := s.RerollPlayer(ctx, rerollOrganizer, "2"); err != nil {
			t.Fatal(err)
		}
		for _, c := range load(t, repo).Eliminations {
			if c.Status != "pending" {
				t.Fatalf("hunter's claim was %s", c.Status)
			}
		}
	})
	t.Run("a hunter with a pending claim is never picked as the new hunter", func(t *testing.T) {
		for round := 0; round < 40; round++ {
			s, repo := rerollGame(t, 6, nil)
			if _, err := s.ReportElimination(ctx, player("4"), "5"); err != nil {
				t.Fatal(err)
			}
			if err := s.RerollPlayer(ctx, rerollOrganizer, "2"); err != nil {
				t.Fatalf("a free placement existed: %v", err)
			}
			g := load(t, repo)
			if g.Players[4].VictimID != "5" || g.Players[4].AssignmentChangedAt != nil {
				t.Fatalf("player with a pending claim was rerolled: %+v", g.Players[4])
			}
		}
	})
	t.Run("reroll all is blocked by any pending claim", func(t *testing.T) {
		s, repo := rerollGame(t, 6, nil)
		if _, err := s.ReportElimination(ctx, player("4"), "5"); err != nil {
			t.Fatal(err)
		}
		before := load(t, repo)
		if err := s.RerollAll(ctx, rerollOrganizer); !errors.Is(err, services.ErrPendingElimination) {
			t.Fatalf("got %v", err)
		}
		if after := load(t, repo); after.Revision != before.Revision {
			t.Fatal("blocked reroll wrote the game")
		}
	})
}

func TestRerollFallbackModeKeepsHunterRules(t *testing.T) {
	ctx := context.Background()
	// Team a holds 3 of 5 players, so no safe circle exists. Fallback targets:
	// a1->b, a2->c, a3->b, b->a1, c->a1 (shared victims).
	s, repo := rerollGame(t, 5, []string{"a", "a", "a", "b", "c"})
	g := load(t, repo)
	for i, v := range []string{"3", "4", "3", "0", "0"} {
		g.Players[i].VictimID = v
	}
	store(t, repo, g)
	if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); err != nil {
		t.Fatal(err)
	}
	after := load(t, repo)
	if after.Players[0].VictimID != "4" {
		t.Fatalf("a1 victim %s, want the other opponent 4", after.Players[0].VictimID)
	}
	for i := 1; i < 5; i++ {
		if after.Players[i].VictimID != g.Players[i].VictimID || after.Players[i].Mission != g.Players[i].Mission {
			t.Fatalf("unaffected player %d changed", i)
		}
	}
	if marks := changedMarkers(after); len(marks) != 1 || !marks["0"] {
		t.Fatalf("markers %v", marks)
	}
	if after.Players[0].Mission == g.Players[0].Mission {
		t.Fatal("mission not rerolled")
	}
	// A second reroll flips back to the other opponent.
	if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); err != nil {
		t.Fatal(err)
	}
	if v := load(t, repo).Players[0].VictimID; v != "3" {
		t.Fatalf("second reroll victim %s", v)
	}
}

func TestRerollAllDealsAWholeNewCircleAndMissions(t *testing.T) {
	ctx := context.Background()
	for _, teams := range [][]string{nil, {"a", "b", "c", "a", "b", "c", "a", "b"}} {
		s, repo := rerollGame(t, 8, teams)
		g := load(t, repo)
		now := time.Now()
		g.Players[7].EliminatedAt, g.Players[7].VictimID, g.Players[7].Mission = &now, "", ""
		g.Players[6].VictimID = "0"
		store(t, repo, g)
		if err := s.RerollAll(ctx, rerollOrganizer); err != nil {
			t.Fatal(err)
		}
		after := load(t, repo)
		assertOneCycle(t, after, teams != nil)
		for i, p := range after.Players {
			if i == 7 {
				if p.Mission != "" || p.VictimID != "" || p.AssignmentChangedAt != nil {
					t.Fatalf("eliminated player touched: %+v", p)
				}
				continue
			}
			if !strings.HasPrefix(p.Mission, "Mission ") || p.AssignmentChangedAt == nil {
				t.Fatalf("player %d not re-dealt: %+v", i, p)
			}
		}
		if after.Revision != g.Revision+1 {
			t.Fatal("reroll all must be one write")
		}
	}
}

func TestRerollAllFallsBackWhenNoSafeCircleExists(t *testing.T) {
	s, repo := rerollGame(t, 5, []string{"a", "a", "a", "b", "c"})
	g := load(t, repo)
	for i, v := range []string{"3", "4", "3", "0", "0"} {
		g.Players[i].VictimID = v
	}
	store(t, repo, g)
	if err := s.RerollAll(context.Background(), rerollOrganizer); err != nil {
		t.Fatal(err)
	}
	after := load(t, repo)
	byID := map[string]models.Player{}
	for _, p := range after.Players {
		byID[p.ID] = p
	}
	for _, p := range after.Players {
		v, ok := byID[p.VictimID]
		if !ok || v.TeamID == p.TeamID {
			t.Fatalf("%s has invalid victim %q", p.ID, p.VictimID)
		}
	}
}

func TestOnlyTheAffectedPlayerSeesTheRerollMarker(t *testing.T) {
	ctx := context.Background()
	s, repo := rerollGame(t, 6, nil)
	if err := s.RerollPlayer(ctx, rerollOrganizer, "2"); err != nil {
		t.Fatal(err)
	}
	g := load(t, repo)
	marked := changedMarkers(g)
	views := map[string]models.GameView{"": services.View(g, rerollOrganizer)}
	for _, p := range g.Players {
		views[p.ID] = services.View(g, models.Access{GameID: g.ID, PlayerID: p.ID})
	}
	for id, v := range views {
		data, _ := json.Marshal(v)
		has := strings.Contains(string(data), "assignmentChangedAt")
		if id == "" && has {
			t.Fatal("organizer view carries the player marker")
		}
		if id != "" && has != marked[id] {
			t.Fatalf("player %s sees marker=%v, want %v", id, has, marked[id])
		}
		for _, other := range v.Players {
			if other.AssignmentChangedAt != nil {
				t.Fatal("player list leaks the marker")
			}
		}
	}
}

func alternatingTeams(n int) []string {
	teams := make([]string, n)
	for i := range teams {
		teams[i] = []string{"a", "b"}[i%2]
	}
	return teams
}

func changedVictims(before, after *models.Game) map[string]bool {
	changed := map[string]bool{}
	bv, av := victims(before), victims(after)
	for id, v := range bv {
		if av[id] != v {
			changed[id] = true
		}
	}
	return changed
}

// assertSwapReroll checks the invariants of a teammate-swap reroll of x.
func assertSwapReroll(t *testing.T, before, after *models.Game, x string) {
	t.Helper()
	assertOneCycle(t, after, true)
	bv, av := victims(before), victims(after)
	changed := changedVictims(before, after)
	if len(changed) != 4 || !changed[x] {
		t.Fatalf("x=%s: changed %v, want exactly 4 including x", x, changed)
	}
	if av[x] == bv[x] {
		t.Fatalf("x=%s kept its victim", x)
	}
	for id, v := range av {
		if v == x && bv[id] != v {
			t.Fatalf("x=%s: hunter %s changed", x, id)
		}
	}
	marks := changedMarkers(after)
	if len(marks) != 4 {
		t.Fatalf("markers %v, changed %v", marks, changed)
	}
	for id := range changed {
		if !marks[id] {
			t.Fatalf("%s changed without a marker", id)
		}
	}
	for i := range after.Players {
		p, old := after.Players[i], before.Players[i]
		if (p.ID == x) == (p.Mission == old.Mission) {
			t.Fatalf("mission of %s: %q -> %q", p.ID, old.Mission, p.Mission)
		}
	}
	if after.Revision != before.Revision+1 {
		t.Fatal("reroll must be one revision-checked write")
	}
}

func TestRerollPlayerTwoTeamGamesSwapTheVictimWithATeammate(t *testing.T) {
	ctx := context.Background()
	// Four players cannot work: see the four-player refusal test below.
	for _, n := range []int{6, 8, 10} {
		for x := 0; x < n; x++ {
			for round := 0; round < 30; round++ {
				s, repo := rerollGame(t, n, alternatingTeams(n))
				before := load(t, repo)
				if err := s.RerollPlayer(ctx, rerollOrganizer, fmt.Sprint(x)); err != nil {
					t.Fatalf("n=%d x=%d: %v", n, x, err)
				}
				assertSwapReroll(t, before, load(t, repo), fmt.Sprint(x))
			}
		}
	}
}

func TestRerollPlayerSwapAdjacentCase(t *testing.T) {
	// 0a->1b->2a->3b->4a->5b->0: x=0, b=1, c=2, d=3 (5 is x's hunter, so 3 is
	// the only candidate). Expected: 0->3->2->1->4, with 4->5->0 untouched.
	for round := 0; round < 20; round++ {
		s, repo := rerollGame(t, 6, alternatingTeams(6))
		before := load(t, repo)
		if err := s.RerollPlayer(context.Background(), rerollOrganizer, "0"); err != nil {
			t.Fatal(err)
		}
		after := load(t, repo)
		want := map[string]string{"0": "3", "3": "2", "2": "1", "1": "4", "4": "5", "5": "0"}
		for id, v := range victims(after) {
			if v != want[id] {
				t.Fatalf("victims %v, want %v", victims(after), want)
			}
		}
		assertSwapReroll(t, before, after, "0")
	}
}

func TestRerollPlayerSwapRefusedInFourPlayerTwoTeamGame(t *testing.T) {
	// 0a->1b->2a->3b: the only teammate of 1 is 3, x=0's hunter. Swapping would
	// reverse the circle and change x's hunter, so it is refused.
	s, repo := rerollGame(t, 4, alternatingTeams(4))
	before := load(t, repo)
	for x := 0; x < 4; x++ {
		if err := s.RerollPlayer(context.Background(), rerollOrganizer, fmt.Sprint(x)); !errors.Is(err, services.ErrRerollImpossible) {
			t.Fatalf("x=%d: got %v", x, err)
		}
	}
	if after := load(t, repo); after.Revision != before.Revision {
		t.Fatal("refused reroll wrote the game")
	}
}

func TestRerollPlayerPrefersMovingTheVictimOverSwapping(t *testing.T) {
	ctx := context.Background()
	// Three teams, x's next-next victim is a stranger: the move works, so the
	// swap (four changes) must not be used even though swap candidates exist.
	teams := []string{"a", "b", "c", "a", "b", "c", "a", "b", "c", "a", "b", "c"}
	for round := 0; round < 60; round++ {
		s, repo := rerollGame(t, len(teams), teams)
		before := load(t, repo)
		if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); err != nil {
			t.Fatal(err)
		}
		after := load(t, repo)
		assertOneCycle(t, after, true)
		if changed := changedVictims(before, after); len(changed) != 3 {
			t.Fatalf("changed %v, want the three-change move", changed)
		}
		if len(changedMarkers(after)) != 3 {
			t.Fatalf("markers %v", changedMarkers(after))
		}
	}
}

func TestRerollPlayerSwapsInAThreeTeamGameWhenNoSlotExists(t *testing.T) {
	// 0a->1b->2a->3b->4a->5c->0: x=0 would target its teammate 2 (the move is
	// impossible); b's only eligible teammate is 3.
	for round := 0; round < 20; round++ {
		s, repo := rerollGame(t, 6, []string{"a", "b", "a", "b", "a", "c"})
		before := load(t, repo)
		if err := s.RerollPlayer(context.Background(), rerollOrganizer, "0"); err != nil {
			t.Fatal(err)
		}
		assertSwapReroll(t, before, load(t, repo), "0")
	}
}

func TestRerollPlayerSwapRespectsPendingClaims(t *testing.T) {
	ctx := context.Background()
	player := func(id string) models.Access { return models.Access{GameID: "reroll-game", PlayerID: id} }
	// 6 players, x=0: the only swap is b=1 with d=3, changing 0, 3, 2 and 1.
	// Player i hunts player i+1, so the blocker named is the claimant's victim.
	for claimant := 0; claimant <= 3; claimant++ {
		t.Run(fmt.Sprintf("claim by %d blocks the only swap", claimant), func(t *testing.T) {
			s, repo := rerollGame(t, 6, alternatingTeams(6))
			if _, err := s.ReportElimination(ctx, player(fmt.Sprint(claimant)), fmt.Sprint(claimant+1)); err != nil {
				t.Fatal(err)
			}
			before := load(t, repo)
			err := s.RerollPlayer(ctx, rerollOrganizer, "0")
			if !errors.Is(err, services.ErrPendingElimination) || err.Error() != fmt.Sprintf("Wait until Player %d has answered", claimant+1) {
				t.Fatalf("got %v", err)
			}
			if after := load(t, repo); after.Revision != before.Revision {
				t.Fatal("blocked reroll wrote the game")
			}
		})
	}
	t.Run("claim by an unaffected player does not block", func(t *testing.T) {
		s, repo := rerollGame(t, 6, alternatingTeams(6))
		if _, err := s.ReportElimination(ctx, player("4"), "5"); err != nil {
			t.Fatal(err)
		}
		if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); err != nil {
			t.Fatal(err)
		}
		if p := load(t, repo).Players[4]; p.VictimID != "5" || p.AssignmentChangedAt != nil {
			t.Fatalf("player with a pending claim was rerolled: %+v", p)
		}
	})
	t.Run("a candidate whose swap would change a claimant is skipped", func(t *testing.T) {
		// 8 players, x=0: candidates d=3 (changes 0,3,2,1) and d=5 (changes
		// 0,5,4,1). A claim by 2 leaves d=5; a claim by 4 leaves d=3.
		for claimant := 2; claimant <= 4; claimant += 2 {
			for round := 0; round < 30; round++ {
				s, repo := rerollGame(t, 8, alternatingTeams(8))
				if _, err := s.ReportElimination(ctx, player(fmt.Sprint(claimant)), fmt.Sprint(claimant+1)); err != nil {
					t.Fatal(err)
				}
				if err := s.RerollPlayer(ctx, rerollOrganizer, "0"); err != nil {
					t.Fatalf("a free swap existed: %v", err)
				}
				g := load(t, repo)
				if p := g.Players[claimant]; p.AssignmentChangedAt != nil || p.VictimID != fmt.Sprint(claimant+1) {
					t.Fatalf("claimant %d was rerolled: %+v", claimant, p)
				}
				assertOneCycle(t, g, true)
			}
		}
	})
}
