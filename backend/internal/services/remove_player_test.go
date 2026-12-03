package services_test

import (
	"context"
	"errors"
	"testing"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func TestRemovePlayerClearsRosterTeamPhotoAndPendingRequests(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	if _, err := f.photos.Put(ctx, f.owner, "p0", photoPNG(t)); err != nil {
		t.Fatal(err)
	}
	if len(f.store.objects) != 1 {
		t.Fatalf("want one photo object, got %d", len(f.store.objects))
	}
	g := f.game(t)
	g.Mode = models.ModeTeam
	g.Teams = []models.Team{{ID: "t1", Name: "Red"}}
	g.Players[0].TeamID, g.Players[1].TeamID = "t1", "t1"
	g.Withdrawals = []models.Withdrawal{{PlayerID: "p0"}, {PlayerID: "p1"}}
	f.save(t, g)

	if err := f.games.RemovePlayer(ctx, f.owner, "p0"); err != nil {
		t.Fatal(err)
	}
	g = f.game(t)
	if len(g.Players) != 2 || g.Players[0].ID != "p1" {
		t.Fatalf("roster after removal: %+v", g.Players)
	}
	if len(g.Withdrawals) != 1 || g.Withdrawals[0].PlayerID != "p1" {
		t.Fatalf("withdrawals after removal: %+v", g.Withdrawals)
	}
	for _, v := range services.View(g, f.owner).Teams {
		for _, id := range v.PlayerIDs {
			if id == "p0" {
				t.Fatal("removed player still on a team")
			}
		}
	}
	if len(f.store.objects) != 0 {
		t.Fatalf("photo object not deleted: %v", f.store.objects)
	}
	// The removed player's access no longer works, and says why.
	if err := f.games.RemovePlayer(ctx, f.owner, "p0"); !errors.Is(err, services.ErrNotFound) {
		t.Fatalf("second removal: %v, want ErrNotFound", err)
	}
}

func TestRemovePlayerSucceedsWhenPhotoStorageFails(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	if _, err := f.photos.Put(ctx, f.owner, "p0", photoPNG(t)); err != nil {
		t.Fatal(err)
	}
	f.store.deleteError = errors.New("storage down")
	if err := f.games.RemovePlayer(ctx, f.owner, "p0"); err != nil {
		t.Fatalf("a storage failure must not fail the removal: %v", err)
	}
	if len(f.game(t).Players) != 2 {
		t.Fatal("player not removed")
	}
}

func TestRemovePlayerRules(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	if err := f.games.RemovePlayer(ctx, f.player, "p1"); !errors.Is(err, services.ErrForbidden) {
		t.Fatalf("player removing: %v, want ErrForbidden", err)
	}
	if err := f.games.RemovePlayer(ctx, f.owner, "nobody"); !errors.Is(err, services.ErrNotFound) {
		t.Fatalf("unknown player: %v, want ErrNotFound", err)
	}
	for _, status := range []string{"active", "ended"} {
		g := f.game(t)
		g.Status = status
		f.save(t, g)
		err := f.games.RemovePlayer(ctx, f.owner, "p1")
		if !errors.Is(err, services.ErrConflict) {
			t.Fatalf("%s game: %v, want a conflict (409)", status, err)
		}
		if len(f.game(t).Players) != 3 {
			t.Fatalf("%s game lost a player", status)
		}
	}
}

func TestRemovedPlayersCredentialsGetPlayerRemoved(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	issued, err := f.games.AddPlayers(ctx, f.owner, []string{"Carol"})
	if err != nil {
		t.Fatal(err)
	}
	admission, err := f.games.Login(ctx, "INVITE", issued[0].Code, "player")
	if err != nil {
		t.Fatal(err)
	}
	secret, _, err := f.games.IssuePlayerSession(ctx, admission.Token)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.games.RemovePlayer(ctx, f.owner, issued[0].ID); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.games.Authorize(ctx, admission.Token); !errors.Is(err, services.ErrPlayerRemoved) || !errors.Is(err, services.ErrUnauthorized) {
		t.Fatalf("token after removal: %v", err)
	}
	if _, err := f.games.ValidatePlayerSession(ctx, "g1", secret); !errors.Is(err, services.ErrPlayerRemoved) {
		t.Fatalf("remember session after removal: %v", err)
	}
	if _, err := f.games.ResumePlayerSession(ctx, "g1", secret); err == nil {
		t.Fatal("remember session was exchanged after removal")
	}
	if _, err := f.games.Login(ctx, "INVITE", issued[0].Code, "player"); err == nil {
		t.Fatal("private code still logs in after removal")
	}
}

func TestPlayerNumbersAreNeverReusedAfterARemoval(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	g := f.game(t)
	for i := range g.Players {
		g.Players[i].Number = i + 1
	}
	f.save(t, g)
	if err := f.games.RemovePlayer(ctx, f.owner, "p0"); err != nil { // numbers 2 and 3 remain
		t.Fatal(err)
	}
	if _, err := f.games.AddPlayers(ctx, f.owner, []string{"Dave", "Erin"}); err != nil {
		t.Fatal(err)
	}
	seen := map[int]bool{}
	for _, p := range f.game(t).Players {
		if seen[p.Number] {
			t.Fatalf("duplicate player number %d", p.Number)
		}
		seen[p.Number] = true
	}
	if len(seen) != 4 {
		t.Fatalf("players: %d", len(seen))
	}
}

func TestStartAfterARemovalAssignsNothingToTheRemovedPlayer(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	g := f.game(t)
	now := g.CreatedAt
	g.Players = append(g.Players, models.Player{ID: "p3", Name: "Dana", JoinedAt: &now, CredentialVersion: 1})
	g.Missions = []models.LobbyMission{{ID: "m1", Text: "Mission", Enabled: true}}
	f.save(t, g)
	if err := f.games.RemovePlayer(ctx, f.owner, "p1"); err != nil {
		t.Fatal(err)
	}
	if err := f.games.Transition(ctx, f.owner, "start"); err != nil {
		t.Fatal(err)
	}
	g = f.game(t)
	if len(g.Players) != 3 {
		t.Fatalf("players: %d", len(g.Players))
	}
	for _, p := range g.Players {
		if p.ID == "p1" {
			t.Fatal("removed player is in the started game")
		}
		if p.Included && (p.VictimID == "p1" || p.VictimID == "") { // p2 never joined
			t.Fatalf("%s has victim %q", p.ID, p.VictimID)
		}
	}
}
