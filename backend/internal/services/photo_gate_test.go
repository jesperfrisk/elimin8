package services_test

import (
	"context"
	"errors"
	"testing"

	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func TestStartRequiresAPhotoForEveryJoinedPlayer(t *testing.T) {
	s, repo, admission, owner, players := setup(t)
	ctx := context.Background()
	if _, err := s.AddMissions(ctx, owner, []string{"Task"}); err != nil {
		t.Fatal(err)
	}
	extra, err := s.AddPlayers(ctx, owner, []string{"Never joined"})
	if err != nil {
		t.Fatal(err)
	}
	_ = extra // invited but not joined: needs no photo
	joinPlayers(t, s, admission, players)

	err = s.Transition(ctx, owner, "start")
	var missing *services.ErrMissingPhotos
	if !errors.As(err, &missing) {
		t.Fatalf("start without photos = %v", err)
	}
	if len(missing.Players) != 2 || missing.Players[0].Name != "Alice" || missing.Players[1].Name != "Bob" {
		t.Fatalf("missing list = %+v", missing.Players)
	}
	g, _ := repo.Get(ctx, owner.GameID)
	if g.Status != "lobby" || g.Players[0].VictimID != "" {
		t.Fatal("rejected start changed the game")
	}

	// One photo is not enough; only the player still lacking one is listed.
	g.Players[0].PhotoID = "photo-a"
	r := g.Revision
	g.Revision++
	if err = repo.Save(ctx, g, r); err != nil {
		t.Fatal(err)
	}
	err = s.Transition(ctx, owner, "start")
	if !errors.As(err, &missing) || len(missing.Players) != 1 || missing.Players[0].Name != "Bob" {
		t.Fatalf("partial photos = %v", err)
	}

	repo.PhotographJoined(owner.GameID)
	if err = s.Transition(ctx, owner, "start"); err != nil {
		t.Fatal(err)
	}
}
