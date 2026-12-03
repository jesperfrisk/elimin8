package services_test

import (
	"context"
	"testing"
)

// Photos are optional (#146): the old start gate (#126) is gone.
func TestStartSucceedsWhenNoPlayerHasAPhoto(t *testing.T) {
	s, repo, admission, owner, players := setup(t)
	ctx := context.Background()
	if _, err := s.AddMissions(ctx, owner, []string{"Task"}); err != nil {
		t.Fatal(err)
	}
	joinPlayers(t, s, admission, players)

	if g, _ := repo.Get(ctx, owner.GameID); g.Players[0].PhotoID != "" || g.Players[1].PhotoID != "" {
		t.Fatal("test setup should have players without photos")
	}
	if err := s.Transition(ctx, owner, "start"); err != nil {
		t.Fatalf("start without photos = %v", err)
	}
	g, _ := repo.Get(ctx, owner.GameID)
	if g.Status != "active" {
		t.Fatalf("status = %q", g.Status)
	}
}
