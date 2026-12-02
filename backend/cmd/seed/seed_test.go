package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/jesperfrisk/elimin8/backend/internal/controllers"
	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
	"github.com/jesperfrisk/elimin8/backend/internal/storage"
	"github.com/jesperfrisk/elimin8/backend/internal/testutil"
)

type seedRepository struct {
	*testutil.Memory
	failSession atomic.Bool
}

func (r *seedRepository) PutPlayerSession(ctx context.Context, session models.PlayerSession) error {
	if r.failSession.Swap(false) {
		return errors.New("injected session persistence failure")
	}
	return r.Memory.PutPlayerSession(ctx, session)
}

// memoryPhotos is an in-memory photo store so the seeder's photo uploads run
// against the real photo controller and service.
type memoryPhotos struct {
	mu      sync.Mutex
	objects map[string][]byte
}

func (m *memoryPhotos) Put(_ context.Context, key string, data []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.objects[key] = data
	return nil
}
func (m *memoryPhotos) Get(_ context.Context, key string) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	data, ok := m.objects[key]
	if !ok {
		return nil, services.ErrNotFound
	}
	return data, nil
}
func (m *memoryPhotos) Delete(_ context.Context, key string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.objects, key)
	return nil
}
func (m *memoryPhotos) List(context.Context, string) ([]storage.Object, error) { return nil, nil }

type apiFixture struct {
	repo    *seedRepository
	svc     *services.GameService
	server  *httptest.Server
	before  func(http.ResponseWriter, *http.Request) bool
	after   func(*http.Request, *httptest.ResponseRecorder) bool
	retired atomic.Int32
}

func fixture(t *testing.T) *apiFixture {
	t.Helper()
	f := &apiFixture{repo: &seedRepository{Memory: testutil.NewMemory()}}
	f.svc = services.NewGameService(f.repo)
	ctl := controllers.NewGameController(f.svc)
	ctl.SetRateLimit(600)
	mux := http.NewServeMux()
	ctl.Register(mux)
	photos := services.NewPhotoService(f.svc, &memoryPhotos{objects: map[string][]byte{}})
	controllers.NewPhotoController(f.svc, photos).Register(mux)
	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "POST" && strings.HasSuffix(r.URL.Path, "/players") {
			f.retired.Add(1)
		}
		if f.before != nil && f.before(w, r) {
			return
		}
		result := httptest.NewRecorder()
		mux.ServeHTTP(result, r)
		if f.after != nil && f.after(r, result) {
			http.Error(w, "injected lost response", 503)
			return
		}
		for key, values := range result.Header() {
			for _, value := range values {
				w.Header().Add(key, value)
			}
		}
		w.WriteHeader(result.Code)
		_, _ = w.Write(result.Body.Bytes())
	}))
	t.Cleanup(f.server.Close)
	return f
}

func execute(f *apiFixture, path string) (string, error) {
	var out bytes.Buffer
	err := run(context.Background(), []string{"--api-url", f.server.URL, "--web-url", "http://localhost:13996", "--manifest", path}, &out)
	return out.String(), err
}

func readCheckpoint(t *testing.T, path, api string) *manifest {
	t.Helper()
	m, err := loadManifest(path, api)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestSeedCreatesStartableLobbiesReusesAndRenewsWithoutTouchingUnrelatedData(t *testing.T) {
	f := fixture(t)
	unrelated, err := f.svc.Create(context.Background(), "Unrelated family game", "leave alone")
	if err != nil {
		t.Fatal(err)
	}
	f.repo.Games[unrelated.Game.ID].Players = []models.Player{{ID: "historical", Name: "Existing guest", PhotoID: "private-photo"}}
	before, _ := json.Marshal(f.repo.Games[unrelated.Game.ID])
	path := filepath.Join(t.TempDir(), ".dev-seed.json")
	output, err := execute(f, path)
	if err != nil {
		t.Fatal(err)
	}
	m := readCheckpoint(t, path, f.server.URL)
	if len(m.Games) != 2 || len(f.repo.Games) != 3 {
		t.Fatal("expected exactly two generated games and the unrelated game")
	}
	revisions := map[string]int64{}
	for _, data := range examples {
		record := m.Games[data.key]
		g := f.repo.Games[record.ID]
		if g.Status != "lobby" || len(g.Players) != 4 || len(g.Missions) != 3 {
			t.Fatal("generated game is not a populated ready lobby")
		}
		for _, p := range g.Players {
			if p.JoinedAt == nil {
				t.Fatal("seed players must join through the real API")
			}
		}
		for _, mission := range g.Missions {
			if !mission.Enabled {
				t.Fatal("seed missions must be enabled")
			}
		}
		if data.mode == "team" {
			if g.Mode != models.ModeTeam || len(g.Teams) != 2 {
				t.Fatal("team example must contain two teams")
			}
			counts := map[string]int{}
			for _, p := range g.Players {
				counts[p.TeamID]++
			}
			if counts[""] != 0 || len(counts) != 2 {
				t.Fatal("every joined team player needs a valid team")
			}
		}
		revisions[g.ID] = g.Revision
		if strings.Contains(output, record.Owner.Token) || strings.Contains(output, record.Owner.Code) {
			t.Fatal("organizer secrets leaked to output")
		}
		for _, p := range record.Players {
			if strings.Contains(output, p.Code) || strings.Contains(output, p.Token) {
				t.Fatal("player secrets leaked to output")
			}
		}
		if !strings.Contains(output, "http://localhost:13996/#/join/"+record.Invitation) {
			t.Fatal("expected frontend-origin join link")
		}
	}
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	if len(f.repo.Games) != 3 {
		t.Fatal("repeat duplicated examples")
	}
	for id, revision := range revisions {
		if f.repo.Games[id].Revision != revision {
			t.Fatal("repeat changed an already-valid lobby")
		}
	}
	// Access expiry/reset of ephemeral admissions must recover through saved private codes.
	f.repo.Access = map[string]models.Access{}
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	after, _ := json.Marshal(f.repo.Games[unrelated.Game.ID])
	if !bytes.Equal(before, after) {
		t.Fatal("unrelated game or photo was modified")
	}
	if f.retired.Load() != 0 {
		t.Fatal("seeder called the retiring pre-add endpoint")
	}
	// Use the actual service's start validation after all repeat assertions.
	m = readCheckpoint(t, path, f.server.URL)
	for _, record := range m.Games {
		access, _, err := f.svc.Authorize(context.Background(), record.Owner.Token)
		if err != nil {
			t.Fatal(err)
		}
		if err := f.svc.Transition(context.Background(), access, "start"); err != nil {
			t.Fatalf("example was not start-eligible: %v", err)
		}
	}
}

func TestPartialFailureResumesKnownProgressAndLostMissionResponse(t *testing.T) {
	f := fixture(t)
	failed := false
	f.after = func(r *http.Request, result *httptest.ResponseRecorder) bool {
		if !failed && r.Method == "POST" && strings.HasSuffix(r.URL.Path, "/missions") && result.Code == 201 {
			failed = true
			return true
		}
		return false
	}
	path := filepath.Join(t.TempDir(), "progress.json")
	if _, err := execute(f, path); err == nil {
		t.Fatal("expected injected partial failure")
	}
	m := readCheckpoint(t, path, f.server.URL)
	id := m.Games["individual"].ID
	if id == "" || len(m.Games["individual"].Players) != 4 {
		t.Fatal("successful progress was not checkpointed")
	}
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	m = readCheckpoint(t, path, f.server.URL)
	if m.Games["individual"].ID != id || len(f.repo.Games) != 2 || len(f.repo.Games[id].Missions) != 3 {
		t.Fatal("partial retry duplicated known game or missions")
	}
}

func TestUncertainJoinReconcilesIntendedPlayerAndResetsOnlyThatRecoveryCode(t *testing.T) {
	f := fixture(t)
	failed := false
	f.after = func(r *http.Request, result *httptest.ResponseRecorder) bool {
		if !failed && r.URL.Path == "/api/join" && result.Code == 201 {
			failed = true
			return true
		}
		return false
	}
	path := filepath.Join(t.TempDir(), "progress.json")
	if _, err := execute(f, path); err == nil {
		t.Fatal("expected lost join response")
	}
	m := readCheckpoint(t, path, f.server.URL)
	id := m.Games["individual"].ID
	playerID := f.repo.Games[id].Players[0].ID
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	m = readCheckpoint(t, path, f.server.URL)
	if len(f.repo.Games[id].Players) != 4 || m.Games["individual"].Players[examples[0].names[0]].ID != playerID {
		t.Fatal("uncertain join duplicated or replaced the original identity")
	}
}

func TestIncompleteRegistrationCheckpointsCodeBeforeRetryingAccess(t *testing.T) {
	f := fixture(t)
	f.repo.failSession.Store(true)
	f.before = func(w http.ResponseWriter, r *http.Request) bool {
		if r.URL.Path == "/api/access" {
			http.Error(w, "temporary failure", 503)
			return true
		}
		return false
	}
	path := filepath.Join(t.TempDir(), "progress.json")
	out, err := execute(f, path)
	if err == nil {
		t.Fatal("expected admission recovery interruption")
	}
	m := readCheckpoint(t, path, f.server.URL)
	code := m.Games["individual"].Players[examples[0].names[0]].Code
	if code == "" || strings.Contains(out+err.Error(), code) {
		t.Fatal("incomplete registration code was lost or exposed")
	}
	f.before = nil
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	if len(f.repo.Games) != 2 {
		t.Fatal("incomplete registration retry duplicated a game")
	}
}

func TestUncertainCreationNeverBlindlyDuplicates(t *testing.T) {
	f := fixture(t)
	f.after = func(r *http.Request, result *httptest.ResponseRecorder) bool {
		return r.URL.Path == "/api/games" && result.Code == 201
	}
	path := filepath.Join(t.TempDir(), "progress.json")
	if _, err := execute(f, path); err == nil {
		t.Fatal("expected uncertain creation")
	}
	if _, err := execute(f, path); err == nil || !strings.Contains(err.Error(), "unknown outcome") {
		t.Fatal("uncertain creation must stop for recovery")
	}
	if len(f.repo.Games) != 1 {
		t.Fatal("retry duplicated an unconfirmed creation")
	}
}

func TestDatabaseResetReplacesOnlyConfirmedMissingSeedGames(t *testing.T) {
	f := fixture(t)
	path := filepath.Join(t.TempDir(), "progress.json")
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	before := readCheckpoint(t, path, f.server.URL)
	f.repo.Games = map[string]*models.Game{}
	f.repo.Access = map[string]models.Access{}
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	after := readCheckpoint(t, path, f.server.URL)
	for key, old := range before.Games {
		if after.Games[key].ID == old.ID {
			t.Fatal("reset did not replace stale example")
		}
	}
	if len(f.repo.Games) != 2 {
		t.Fatal("reset should leave exactly two generated examples")
	}
}

func TestOriginMismatchAndBadInputsNeverSendCredentials(t *testing.T) {
	f := fixture(t)
	path := filepath.Join(t.TempDir(), "progress.json")
	if _, err := execute(f, path); err != nil {
		t.Fatal(err)
	}
	m := readCheckpoint(t, path, f.server.URL)
	m.APIURL = "http://another-origin.invalid"
	if err := saveManifest(path, m); err != nil {
		t.Fatal(err)
	}
	if _, err := execute(f, path); err == nil || !strings.Contains(err.Error(), "another API origin") {
		t.Fatal("credential manifest must be origin-bound")
	}
	for _, raw := range []string{"file:///tmp/api", "http://user:secret@localhost", "http://localhost/path", "http://localhost?code=secret", "http://localhost#secret"} {
		if _, err := origin(raw); err == nil {
			t.Fatal("unsafe origin accepted")
		}
	}
}

func TestManifestPermissionsAtomicReplacementAndWriterLock(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".dev-seed.json")
	m := &manifest{Version: 1, APIURL: "http://localhost:8080", Games: map[string]*seedGame{}}
	if err := saveManifest(path, m); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("manifest must be private")
	}
	unlock, err := lockManifest(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := lockManifest(path); err == nil {
		t.Fatal("concurrent writer lock was ignored")
	}
	unlock()
	unlock, err = lockManifest(path)
	if err != nil {
		t.Fatal("released writer lock was not reusable")
	}
	unlock()
	m.Games["individual"] = &seedGame{Players: map[string]credential{}, Pending: &pendingIntent{Kind: "create"}}
	if err := saveManifest(path, m); err != nil {
		t.Fatal(err)
	}
	loaded := readCheckpoint(t, path, m.APIURL)
	if loaded.Games["individual"].Pending == nil {
		t.Fatal("atomic replacement lost new checkpoint")
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 1 {
		t.Fatal("checkpoint leaked temporary files or lock")
	}
}
