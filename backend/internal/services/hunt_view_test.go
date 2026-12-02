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

// huntGame is a started ring a -> b -> c -> a; each player has a photo.
func huntGame(mode models.GameMode) *models.Game {
	now := time.Now().UTC()
	mk := func(id, name, victim, photo, team string) models.Player {
		return models.Player{ID: id, Name: name, JoinedAt: &now, Included: true, VictimID: victim, Mission: "Mission of " + id, PhotoID: photo, TeamID: team}
	}
	return &models.Game{ID: "g1", Status: "active", Mode: mode, StartedAt: &now,
		Teams: []models.Team{{ID: "t1", Name: "Crimson"}, {ID: "t2", Name: "Azure"}},
		Players: []models.Player{
			mk("a", "Ann Archer", "b", "photoa", "t1"),
			mk("b", "Ben Baker", "c", "photob", "t2"),
			mk("c", "Cy Cook", "a", "photoc", "t2"),
		}}
}

func TestMeVictimCarriesOwnVictimPhotoAndTeamOnly(t *testing.T) {
	g := huntGame(models.ModeTeam)
	me := services.View(g, models.Access{GameID: "g1", PlayerID: "a"}).Me
	if me.Victim == nil || me.Victim.ID != "b" || me.Victim.PhotoURL != services.PhotoURL("g1", "photob") || me.Victim.TeamName != "Azure" {
		t.Fatalf("own victim = %+v", me.Victim)
	}
	other := services.View(g, models.Access{GameID: "g1", PlayerID: "b"}).Me
	if other.Victim.ID != "c" || other.Victim.PhotoURL != services.PhotoURL("g1", "photoc") {
		t.Fatalf("other player's victim = %+v", other.Victim)
	}
}

func TestPlayerAndPublicViewsLeakNoOtherVictimPhotoOrTeam(t *testing.T) {
	g := huntGame(models.ModeTeam)
	player, _ := json.Marshal(services.View(g, models.Access{GameID: "g1", PlayerID: "a"}))
	// Player a hunts b: c's photo, anyone's mission but their own, and other victims must not appear.
	for _, secret := range []string{"photoc", "Mission of b", "Mission of c", `"victim":{"id":"c"`, `"victim":{"id":"a"`} {
		if strings.Contains(string(player), secret) {
			t.Fatalf("player view leaks %q: %s", secret, player)
		}
	}
	if !strings.Contains(string(player), "photob") || !strings.Contains(string(player), `"teamName":"Azure"`) {
		t.Fatalf("player view missing own victim data: %s", player)
	}
	// The unauthenticated board view carries no victim, photo reference or team name.
	board, _ := json.Marshal(services.View(g, models.Access{}).Participants)
	for _, secret := range []string{"photo", "victim", "Azure", "Crimson", "mission"} {
		if strings.Contains(string(board), secret) {
			t.Fatalf("participants leak %q: %s", secret, board)
		}
	}
	// Even the organizer's players list never attaches photo/team to a victim.
	for _, p := range services.View(g, models.Access{GameID: "g1"}).Players {
		if p.Victim != nil && (p.Victim.PhotoURL != "" || p.Victim.TeamName != "") {
			t.Fatalf("organizer players list victim carries photo/team: %+v", p.Victim)
		}
	}
}

func TestIndividualGameVictimHasNoTeamName(t *testing.T) {
	g := huntGame(models.ModeIndividual)
	me := services.View(g, models.Access{GameID: "g1", PlayerID: "a"}).Me
	raw, _ := json.Marshal(me.Victim)
	if me.Victim.TeamName != "" || strings.Contains(string(raw), "teamName") {
		t.Fatalf("individual victim has team: %s", raw)
	}
	g.Players[1].PhotoID = ""
	me = services.View(g, models.Access{GameID: "g1", PlayerID: "a"}).Me
	raw, _ = json.Marshal(me.Victim)
	if strings.Contains(string(raw), "photoUrl") {
		t.Fatalf("photoUrl present without photo: %s", raw)
	}
}

func TestHunterMayFetchTheirVictimsPhoto(t *testing.T) {
	f := newPhotoFixture(t)
	ctx := context.Background()
	if _, err := f.photos.Put(ctx, f.owner, "p1", photoPNG(t)); err != nil {
		t.Fatal(err)
	}
	g := f.game(t)
	victimPhoto := g.Players[1].PhotoID
	g.Status = "active"
	g.Players[0].Included, g.Players[1].Included = true, true
	g.Players[0].VictimID, g.Players[1].VictimID = "p1", "p0"
	f.save(t, g)
	if _, err := f.photos.Get(ctx, "g1", victimPhoto, &f.player); err != nil {
		t.Fatalf("hunter cannot fetch victim photo: %v", err)
	}
	if url := services.View(f.game(t), f.player).Me.Victim.PhotoURL; url != services.PhotoURL("g1", victimPhoto) {
		t.Fatalf("victim photo url = %q", url)
	}
}
