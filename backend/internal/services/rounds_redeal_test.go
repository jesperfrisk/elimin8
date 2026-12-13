package services

import (
	"fmt"
	"math/rand"
	"testing"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

func circleGame(count int) (*models.Game, []int) {
	g := &models.Game{ID: "g", Status: "active"}
	var living []int
	for i := 0; i < count; i++ {
		id := fmt.Sprint(i)
		g.Players = append(g.Players, models.Player{ID: id, Included: true, VictimID: fmt.Sprint((i + 1) % count)})
		living = append(living, i)
	}
	return g, living
}

// A round-end re-deal gives nobody the target they already have, whenever that
// is possible, while RerollAll's single try (tries = 1) only does what it did.
func TestRedealAvoidsTheCurrentTargetWhereItCan(t *testing.T) {
	r := rand.New(rand.NewSource(20261210))
	old := victimIntn
	victimIntn = r.Intn
	t.Cleanup(func() { victimIntn = old })

	for deal := 0; deal < 200; deal++ {
		g, living := circleGame(6)
		before := make([]string, len(g.Players))
		for i, p := range g.Players {
			before[i] = p.VictimID
		}
		if err := redealTargets(g, living, avoidCurrentTries); err != nil {
			t.Fatal(err)
		}
		hunted := map[string]bool{}
		for i, p := range g.Players {
			if p.VictimID == before[i] || p.VictimID == p.ID {
				t.Fatalf("deal %d: player %d keeps %q", deal, i, p.VictimID)
			}
			hunted[p.VictimID] = true
		}
		if len(hunted) != 6 {
			t.Fatalf("deal %d: not a circle: %v", deal, hunted)
		}
	}

	// Two players can only hunt each other: nothing better exists, and it still works.
	g, living := circleGame(2)
	if err := redealTargets(g, living, avoidCurrentTries); err != nil {
		t.Fatal(err)
	}
	if g.Players[0].VictimID != "1" || g.Players[1].VictimID != "0" {
		t.Fatalf("two players: %q %q", g.Players[0].VictimID, g.Players[1].VictimID)
	}
}
