package controllers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
)

func (e joinEnv) lookup(code string) *httptest.ResponseRecorder {
	return e.do("GET", "/api/join/"+code, nil, nil)
}

func keysOf(m map[string]any) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func TestLobbyLookupReturnsOnlyNameAndJoinable(t *testing.T) {
	e := newJoinEnv(t, 0)
	// Players, missions and a timer exist, so a leak would have something to show.
	if w := e.join("Alex Tester", nil); w.Code != http.StatusCreated {
		t.Fatalf("join: %d %s", w.Code, w.Body.String())
	}
	w := e.lookup(e.invitation)
	if w.Code != http.StatusOK {
		t.Fatalf("lookup: %d %s", w.Code, w.Body.String())
	}
	body := decode(t, w)
	if got := keysOf(body); len(got) != 2 || got[0] != "joinable" || got[1] != "name" {
		t.Fatalf("lookup leaks more than name and joinable: %s", w.Body.String())
	}
	if body["name"] != "Self join" || body["joinable"] != true {
		t.Fatalf("unexpected lookup: %s", w.Body.String())
	}
	for _, secret := range []string{e.id, "Alex", "players", "invitation", `"me"`, "token"} {
		if strings.Contains(w.Body.String(), secret) {
			t.Fatalf("lookup body contains %q: %s", secret, w.Body.String())
		}
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("Cache-Control = %q", w.Header().Get("Cache-Control"))
	}
	if len(w.Result().Cookies()) != 0 {
		t.Fatal("a lookup set a cookie")
	}
	// The code is read the way a person types it: any case, spaces and dashes.
	loose := strings.ToLower(e.invitation[:4]) + " - " + e.invitation[4:]
	if w := e.lookup(strings.ReplaceAll(loose, " ", "%20")); w.Code != http.StatusOK {
		t.Fatalf("loosely typed code: %d %s", w.Code, w.Body.String())
	}
}

func TestLobbyLookupErrors(t *testing.T) {
	e := newJoinEnv(t, 0)
	// Unknown code: 404 with no machine-readable code and nothing about real lobbies.
	w := e.lookup("NOSUCHCD")
	if w.Code != http.StatusNotFound || decode(t, w)["joinable"] != nil || decode(t, w)["name"] != nil {
		t.Fatalf("unknown: %d %s", w.Code, w.Body.String())
	}
	// Invalid input is a 400, never a lookup.
	for name, path := range map[string]string{"too long": strings.Repeat("A", 33), "only separators": "%20-%20"} {
		if w := e.lookup(path); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	// A started game is a distinct 409 and tells the page nothing else.
	for status, code := range map[string]string{"active": "game_started", "ended": "game_ended"} {
		g, _ := e.repo.Get(context.Background(), e.id)
		g.Status = status
		e.repo.Games[e.id] = g
		w := e.lookup(e.invitation)
		body := decode(t, w)
		if w.Code != http.StatusConflict || body["code"] != code || body["name"] != nil || body["joinable"] != nil {
			t.Fatalf("%s: %d %s", status, w.Code, w.Body.String())
		}
		if strings.Contains(w.Body.String(), "Self join") || strings.Contains(w.Body.String(), e.id) {
			t.Fatalf("%s: the error reveals the game: %s", status, w.Body.String())
		}
	}
}

func TestLobbyLookupIsRateLimitedPerAddressWithRetryAfter(t *testing.T) {
	e := newJoinEnv(t, 0)
	// The budget is shared across codes, so scanning many codes is bounded too.
	for i := 0; i < lobbyLookupsPerMinute; i++ {
		code := e.invitation
		if i%2 == 1 {
			code = "NOSUCHCD"
		}
		if w := e.lookup(code); w.Code == http.StatusTooManyRequests {
			t.Fatalf("lookup %d of %d was throttled", i+1, lobbyLookupsPerMinute)
		}
	}
	w := e.lookup(e.invitation)
	if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") != "60" {
		t.Fatalf("over budget: %d retry-after=%q %s", w.Code, w.Header().Get("Retry-After"), w.Body.String())
	}
	if strings.Contains(w.Body.String(), "Self join") {
		t.Fatalf("a throttled response reveals the game: %s", w.Body.String())
	}
	// The lookup has its own budget: the same address can still join and sign in.
	if w := e.join("Sam Tester", nil); w.Code != http.StatusCreated {
		t.Fatalf("join after lookups: %d %s", w.Code, w.Body.String())
	}
}

func TestLobbyLookupBudgetIsPerAddress(t *testing.T) {
	e := newJoinEnv(t, 0)
	for i := 0; i < lobbyLookupsPerMinute; i++ {
		e.lookup(e.invitation)
	}
	if w := e.lookup(e.invitation); w.Code != http.StatusTooManyRequests {
		t.Fatalf("the first address was not throttled: %d", w.Code)
	}
	// Another client address (no proxy is trusted, so the socket peer counts) has its own budget.
	req := httptest.NewRequest("GET", "/api/join/"+e.invitation, nil)
	req.RemoteAddr = "198.51.100.77:4000"
	w := httptest.NewRecorder()
	e.mux.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("a different address shares the first one's budget: %d %s", w.Code, w.Body.String())
	}
	// A spoofed X-Forwarded-For from an untrusted peer cannot pick a fresh bucket.
	spoof := httptest.NewRequest("GET", "/api/join/"+e.invitation, nil)
	spoof.Header.Set("X-Forwarded-For", "203.0.113.9")
	sw := httptest.NewRecorder()
	e.mux.ServeHTTP(sw, spoof)
	if sw.Code != http.StatusTooManyRequests {
		t.Fatalf("a forged forwarding header escaped the limit: %d", sw.Code)
	}
}
