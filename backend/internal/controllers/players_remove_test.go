package controllers

import (
	"net/http"
	"strings"
	"testing"
)

func authHeader(token string) map[string]string {
	return map[string]string{"Authorization": "Bearer " + token}
}

func playerID(t *testing.T, admission map[string]any) string {
	t.Helper()
	game, _ := admission["game"].(map[string]any)
	me, _ := game["me"].(map[string]any)
	id, _ := me["id"].(string)
	if id == "" {
		t.Fatalf("no player id in %v", admission)
	}
	return id
}

func TestOrganizerRemovesALobbyPlayerCompletely(t *testing.T) {
	e := newJoinEnv(t, 0)
	alexW := e.join("Alex Test", nil)
	bobW := e.join("Bob Test", nil)
	alex, bob := decode(t, alexW), decode(t, bobW)
	alexID := playerID(t, alex)
	alexToken := alex["token"].(string)
	cookie := rememberCookie(t, alexW, e.id)
	gamePath := "/api/games/" + e.id

	if w := e.do("GET", gamePath, nil, authHeader(alexToken)); w.Code != 200 {
		t.Fatalf("alex before removal: %d", w.Code)
	}

	// Only the organizer may remove, and only a player that exists.
	if w := e.do("DELETE", gamePath+"/players/"+alexID, nil, authHeader(bob["token"].(string))); w.Code != 403 {
		t.Fatalf("player removing a player: %d, want 403", w.Code)
	}
	if w := e.do("DELETE", gamePath+"/players/"+alexID, nil, nil); w.Code != 401 {
		t.Fatalf("anonymous removal: %d, want 401", w.Code)
	}
	if w := e.do("DELETE", gamePath+"/players/nobody", nil, authHeader(e.owner)); w.Code != 404 {
		t.Fatalf("unknown player: %d, want 404", w.Code)
	}
	if w := e.do("GET", gamePath, nil, authHeader(alexToken)); w.Code != 200 {
		t.Fatalf("alex was removed by a refused request: %d", w.Code)
	}

	if w := e.do("DELETE", gamePath+"/players/"+alexID, nil, authHeader(e.owner)); w.Code != http.StatusNoContent {
		t.Fatalf("removal: %d %s", w.Code, w.Body.String())
	}
	// Removing again: the player is gone.
	if w := e.do("DELETE", gamePath+"/players/"+alexID, nil, authHeader(e.owner)); w.Code != 404 {
		t.Fatalf("second removal: %d, want 404", w.Code)
	}

	// The removed player's token fails with a machine-readable reason ...
	w := e.do("GET", gamePath, nil, authHeader(alexToken))
	if w.Code != 401 || decode(t, w)["code"] != "player_removed" {
		t.Fatalf("removed token: %d %s", w.Code, w.Body.String())
	}
	// ... and so does their remember cookie.
	ex := e.do("POST", gamePath+"/session", nil, map[string]string{"Origin": "http://example.com", "Cookie": cookie.Name + "=" + cookie.Value})
	if ex.Code != 401 {
		t.Fatalf("removed cookie: %d %s", ex.Code, ex.Body.String())
	}
	// Their recovery code no longer logs in.
	login := e.do("POST", "/api/access", map[string]string{"invitationCode": e.invitation, "code": alex["recoveryCode"].(string), "role": "player"}, nil)
	if login.Code == 200 {
		t.Fatal("removed player logged in with their recovery code")
	}

	// Others are untouched and the organizer view no longer lists Alex.
	if w := e.do("GET", gamePath, nil, authHeader(bob["token"].(string))); w.Code != 200 {
		t.Fatalf("bob: %d", w.Code)
	}
	org := decode(t, e.do("GET", gamePath, nil, authHeader(e.owner)))
	if org["joinedCount"] != float64(1) {
		t.Fatalf("joinedCount = %v", org["joinedCount"])
	}
	for _, p := range org["players"].([]any) {
		if p.(map[string]any)["id"] == alexID {
			t.Fatal("removed player still in the roster")
		}
	}

	// The same person joins again as a new player, with a fresh display number.
	again := e.join("Alex Test", nil)
	if again.Code != http.StatusCreated {
		t.Fatalf("rejoin: %d %s", again.Code, again.Body.String())
	}
	if playerID(t, decode(t, again)) == alexID {
		t.Fatal("rejoin reused the removed player's id")
	}
}

func TestOrganizerRemovesAndEliminatesPlayersInAnActiveGame(t *testing.T) {
	e := newJoinEnv(t, 0)
	alex, bob := decode(t, e.join("Alex Test", nil)), decode(t, e.join("Bob Test", nil))
	cara, dan := decode(t, e.join("Cara Test", nil)), decode(t, e.join("Dan Test", nil))
	gamePath := "/api/games/" + e.id
	owner := authHeader(e.owner)
	if w := e.do("POST", gamePath+"/players/"+playerID(t, alex)+"/eliminate", nil, owner); w.Code != 409 {
		t.Fatalf("eliminate in the lobby: %d, want 409", w.Code)
	}
	if w := e.do("POST", gamePath+"/missions", map[string]any{"texts": []string{"Say the word"}}, owner); w.Code >= 300 {
		t.Fatalf("add mission: %d %s", w.Code, w.Body.String())
	}
	if w := e.do("POST", gamePath+"/start", nil, owner); w.Code >= 300 {
		t.Fatalf("start: %d %s", w.Code, w.Body.String())
	}
	alexPath := gamePath + "/players/" + playerID(t, alex)
	// Only the organizer, only a known player.
	if w := e.do("DELETE", alexPath, nil, authHeader(bob["token"].(string))); w.Code != 403 {
		t.Fatalf("remove by a player: %d, want 403", w.Code)
	}
	if w := e.do("POST", alexPath+"/eliminate", nil, authHeader(bob["token"].(string))); w.Code != 403 {
		t.Fatalf("eliminate by a player: %d, want 403", w.Code)
	}
	if w := e.do("DELETE", gamePath+"/players/nobody", nil, owner); w.Code != 404 {
		t.Fatalf("remove unknown player: %d, want 404", w.Code)
	}
	if w := e.do("POST", gamePath+"/players/nobody/eliminate", nil, owner); w.Code != 404 {
		t.Fatalf("eliminate unknown player: %d, want 404", w.Code)
	}
	if w := e.do("DELETE", alexPath, nil, owner); w.Code != 204 {
		t.Fatalf("remove in an active game: %d %s", w.Code, w.Body.String())
	}
	// The record stays, marked, and the player's own token still works.
	w := e.do("GET", gamePath, nil, authHeader(alex["token"].(string)))
	me, _ := decode(t, w)["me"].(map[string]any)
	if w.Code != 200 || me["status"] != "withdrawn" || me["removedByOrganizer"] != true {
		t.Fatalf("removed player's own view: %d %v", w.Code, me)
	}
	// A player who is already out is a conflict.
	if w := e.do("DELETE", alexPath, nil, owner); w.Code != 409 {
		t.Fatalf("remove a player who is out: %d, want 409", w.Code)
	}
	if w := e.do("POST", alexPath+"/eliminate", nil, owner); w.Code != 409 {
		t.Fatalf("eliminate a player who is out: %d, want 409", w.Code)
	}
	if w := e.do("POST", gamePath+"/players/"+playerID(t, bob)+"/eliminate", nil, owner); w.Code != 204 {
		t.Fatalf("eliminate: %d %s", w.Code, w.Body.String())
	}
	w = e.do("GET", gamePath, nil, authHeader(bob["token"].(string)))
	me, _ = decode(t, w)["me"].(map[string]any)
	if me["status"] != "eliminated" || me["removedByOrganizer"] != true || me["elimination"] != nil {
		t.Fatalf("eliminated player's own view: %v", me)
	}
	// Nobody else's view carries the marker, and neither does the organizer's.
	for _, tok := range []string{cara["token"].(string), dan["token"].(string), e.owner} {
		if w := e.do("GET", gamePath, nil, authHeader(tok)); strings.Contains(w.Body.String(), "removedByOrganizer") {
			t.Fatal("another viewer's response carries the organizer marker")
		}
	}
	// One survivor left: the game ends, and then both actions are 409.
	if w := e.do("POST", gamePath+"/players/"+playerID(t, cara)+"/eliminate", nil, owner); w.Code != 204 {
		t.Fatalf("eliminate down to one survivor: %d %s", w.Code, w.Body.String())
	}
	if w := e.do("GET", gamePath, nil, owner); !strings.Contains(w.Body.String(), `"status":"ended"`) {
		t.Fatalf("game did not end: %s", w.Body.String())
	}
	for _, id := range []string{playerID(t, dan), playerID(t, cara)} {
		if w := e.do("DELETE", gamePath+"/players/"+id, nil, owner); w.Code != 409 {
			t.Fatalf("remove in an ended game: %d, want 409", w.Code)
		}
		if w := e.do("POST", gamePath+"/players/"+id+"/eliminate", nil, owner); w.Code != 409 {
			t.Fatalf("eliminate in an ended game: %d, want 409", w.Code)
		}
	}
}
