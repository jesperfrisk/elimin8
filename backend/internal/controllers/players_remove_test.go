package controllers

import (
	"net/http"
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

func TestRemovingAPlayerAfterTheStartIsAConflict(t *testing.T) {
	e := newJoinEnv(t, 0)
	a := decode(t, e.join("Alex Test", nil))
	e.join("Bob Test", nil)
	gamePath := "/api/games/" + e.id
	if w := e.do("POST", gamePath+"/missions", map[string]any{"texts": []string{"Say the word"}}, authHeader(e.owner)); w.Code >= 300 {
		t.Fatalf("add mission: %d %s", w.Code, w.Body.String())
	}
	if w := e.do("POST", gamePath+"/start", nil, authHeader(e.owner)); w.Code >= 300 {
		t.Fatalf("start: %d %s", w.Code, w.Body.String())
	}
	if w := e.do("DELETE", gamePath+"/players/"+playerID(t, a), nil, authHeader(e.owner)); w.Code != 409 {
		t.Fatalf("removal in an active game: %d, want 409", w.Code)
	}
}
