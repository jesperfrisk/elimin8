package controllers

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"testing"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func TestRetiredOrganizerRegistrationCannotMutateRoster(t *testing.T) {
	e := newJoinEnv(t, 600)
	joined := e.join("Self joined", nil)
	if joined.Code != http.StatusCreated {
		t.Fatal(joined.Code)
	}
	player := decode(t, joined)
	before, err := e.repo.Get(context.Background(), e.id)
	if err != nil {
		t.Fatal(err)
	}
	for _, token := range []string{e.owner, player["token"].(string), ""} {
		w := e.do("POST", "/api/games/"+e.id+"/players", map[string]any{"names": []string{"Not registered"}}, map[string]string{"Authorization": "Bearer " + token})
		if w.Code != http.StatusNotFound && w.Code != http.StatusMethodNotAllowed {
			t.Fatalf("retired endpoint returned %d", w.Code)
		}
		after, err := e.repo.Get(context.Background(), e.id)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(before, after) {
			t.Fatal("retired registration mutated the persisted game")
		}
	}
}

func TestRetirementKeepsResetAndInvalidatesOldPlayerCredentials(t *testing.T) {
	e := newJoinEnv(t, 600)
	joined := e.join("Recover me", nil)
	if joined.Code != 201 {
		t.Fatal(joined.Code)
	}
	player := decode(t, joined)
	token := player["token"].(string)
	oldCode := player["recoveryCode"].(string)
	id := player["game"].(map[string]any)["me"].(map[string]any)["id"].(string)
	cookies := joined.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatal("self-join did not issue a remember cookie")
	}
	secret := cookies[0].Value
	path := "/api/games/" + e.id + "/players/" + id + "/code"
	w := e.do("POST", path, nil, map[string]string{"Authorization": "Bearer " + token})
	if w.Code != 403 {
		t.Fatalf("player reset another credential: %d", w.Code)
	}
	w = e.do("POST", path, nil, map[string]string{"Authorization": "Bearer " + e.owner})
	if w.Code != 200 {
		t.Fatalf("organizer reset failed: %d", w.Code)
	}
	var issued models.IssuedPlayer
	if err := json.Unmarshal(w.Body.Bytes(), &issued); err != nil {
		t.Fatal(err)
	}
	if issued.ID != id || len(issued.Code) != 8 || issued.Code == oldCode {
		t.Fatal("reset did not issue a new one-time code")
	}
	login := func(code string) int {
		return e.do("POST", "/api/access", map[string]string{"invitationCode": e.invitation, "code": code, "role": "player"}, nil).Code
	}
	if login(oldCode) != 401 || login(issued.Code) != 200 {
		t.Fatal("code reset lost its invalidation/recovery semantics")
	}
	if w = e.do("GET", "/api/games/"+e.id, nil, map[string]string{"Authorization": "Bearer " + token}); w.Code != 401 {
		t.Fatal("old bearer remained authorized")
	}
	w = e.do("POST", "/api/games/"+e.id+"/session", nil, map[string]string{"Origin": "http://example.com", "Cookie": playerSessionCookieName(e.id) + "=" + secret})
	if w.Code != 401 {
		t.Fatalf("old remember credential remained authorized: %d", w.Code)
	}
	w = e.do("GET", "/api/games/"+e.id, nil, map[string]string{"Authorization": "Bearer " + e.owner})
	view := decode(t, w)
	for _, p := range view["players"].([]any) {
		row := p.(map[string]any)
		for _, key := range []string{"code", "codeHash", "recoveryCode"} {
			if _, exposed := row[key]; exposed {
				t.Fatalf("roster exposed %s after reset", key)
			}
		}
	}
}

// persistedLegacyRoster simulates reopening a game stored before self-join.
// The historical service fixture writes old unjoined player records to the
// repository. A fresh service/controller then loads those persisted records;
// the retired HTTP registration endpoint is never used or replaced by a bypass.
func persistedLegacyRoster(t *testing.T) (joinEnv, []models.IssuedPlayer) {
	t.Helper()
	e := newJoinEnv(t, 600)
	owner, _, err := e.svc.Authorize(context.Background(), e.owner)
	if err != nil {
		t.Fatal(err)
	}
	old, err := e.svc.AddPlayers(context.Background(), owner, []string{"Legacy returning", "Legacy never joined"})
	if err != nil {
		t.Fatal(err)
	}
	stored, err := e.repo.Get(context.Background(), e.id)
	if err != nil || len(stored.Players) != 2 || stored.Players[0].JoinedAt != nil || stored.Players[1].JoinedAt != nil {
		t.Fatal("legacy fixture was not persisted as unjoined players")
	}
	e.svc = services.NewGameService(e.repo)
	e.mux = http.NewServeMux()
	controller := NewGameController(e.svc)
	controller.SetRateLimit(600)
	controller.Register(e.mux)
	return e, old
}

func TestPersistedLegacyRecoveryExclusionAssignmentsAndLateAdmission(t *testing.T) {
	e, old := persistedLegacyRoster(t)
	login := func(code string) map[string]string {
		return map[string]string{"invitationCode": e.invitation, "code": code, "role": "player"}
	}
	w := e.do("POST", "/api/access", login(old[0].Code), nil)
	if w.Code != 200 {
		t.Fatalf("persisted legacy code could not join: %d", w.Code)
	}
	legacy := decode(t, w)
	if legacy["game"].(map[string]any)["me"].(map[string]any)["id"] != old[0].ID {
		t.Fatal("legacy recovery replaced the identity")
	}
	if w = e.join("New joined player", nil); w.Code != 201 {
		t.Fatal(w.Code)
	}
	owner := map[string]string{"Authorization": "Bearer " + e.owner}
	if w = e.do("POST", "/api/games/"+e.id+"/missions", map[string]any{"texts": []string{"Get a high-five."}}, owner); w.Code != 201 {
		t.Fatal(w.Code)
	}
	// Photo gate: both joined players lack a photo; the unjoined legacy record
	// is not listed and does not need one.
	w = e.do("POST", "/api/games/"+e.id+"/start", nil, owner)
	if w.Code != 409 {
		t.Fatalf("start without photos = %d", w.Code)
	}
	gate := decode(t, w)
	missing, _ := gate["missingPhotos"].([]any)
	if len(missing) != 2 || gate["error"] == "" {
		t.Fatalf("missing photo list = %v", gate)
	}
	for _, m := range missing {
		entry := m.(map[string]any)
		if entry["id"] == "" || entry["name"] == "" || entry["id"] == old[1].ID {
			t.Fatalf("unexpected missing photo entry %v", entry)
		}
	}
	e.repo.PhotographJoined(e.id)
	if w = e.do("POST", "/api/games/"+e.id+"/start", nil, owner); w.Code != 200 {
		t.Fatal(w.Code)
	}
	w = e.do("GET", "/api/games/"+e.id, nil, owner)
	view := decode(t, w)
	if view["participantCount"] != float64(2) {
		t.Fatal("unjoined legacy record entered the game")
	}
	for _, p := range view["players"].([]any) {
		row := p.(map[string]any)
		if row["id"] == old[1].ID {
			if row["included"] != false {
				t.Fatal("historical invitee was included")
			}
			if _, present := row["mission"]; present {
				t.Fatal("unjoined legacy player received a mission")
			}
			if _, present := row["victim"]; present {
				t.Fatal("unjoined legacy player received a victim")
			}
		}
	}
	w = e.do("GET", "/api/games/"+e.id, nil, map[string]string{"Authorization": "Bearer " + legacy["token"].(string)})
	private := decode(t, w)
	if _, exposed := private["players"]; exposed {
		t.Fatal("legacy player received organizer roster")
	}
	if _, exposed := private["missions"]; exposed {
		t.Fatal("legacy player received mission pool")
	}
	if private["me"].(map[string]any)["mission"] != "Get a high-five." {
		t.Fatal("legacy joined player missed assignment")
	}
	for _, status := range []string{"active", "ended"} {
		if w = e.do("POST", "/api/access", login(old[1].Code), nil); w.Code != 409 {
			t.Fatalf("unjoined legacy code entered %s game: %d", status, w.Code)
		}
		if w = e.do("POST", "/api/access", login(old[0].Code), nil); w.Code != 200 {
			t.Fatalf("joined legacy player could not recover in %s game: %d", status, w.Code)
		}
		if status == "active" {
			if w = e.do("POST", "/api/games/"+e.id+"/end", nil, owner); w.Code != 200 {
				t.Fatal(w.Code)
			}
		}
	}
}
