package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

func identifier(value string) bool {
	if value == "" || len(value) > 128 {
		return false
	}
	for _, c := range value {
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
			return false
		}
	}
	return true
}

func lockManifest(path string) (func(), error) {
	f, err := os.OpenFile(path+".lock", os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return nil, fmt.Errorf("cannot acquire manifest lock; another seeder may be running (after a crash, remove its .lock file only when no seeder is active)")
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(path + ".lock")
		return nil, fmt.Errorf("cannot close manifest lock")
	}
	return func() { _ = os.Remove(path + ".lock") }, nil
}

type manifest struct {
	Version int                  `json:"version"`
	APIURL  string               `json:"apiURL"`
	Games   map[string]*seedGame `json:"games"`
}

type credential struct {
	ID    string `json:"id,omitempty"`
	Token string `json:"token,omitempty"`
	Code  string `json:"code,omitempty"`
}

type pendingIntent struct {
	Kind string `json:"kind"`
	Name string `json:"name,omitempty"`
}

type seedGame struct {
	ID         string                `json:"id,omitempty"`
	Invitation string                `json:"invitationCode,omitempty"`
	Owner      credential            `json:"owner"`
	Players    map[string]credential `json:"players"`
	Pending    *pendingIntent        `json:"pending,omitempty"`
}

func loadManifest(path, api string) (*manifest, error) {
	m := &manifest{Version: 1, APIURL: api, Games: map[string]*seedGame{}}
	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return m, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return nil, fmt.Errorf("manifest must be a readable regular file")
	}
	if err := os.Chmod(path, 0600); err != nil {
		return nil, fmt.Errorf("cannot restrict manifest permissions")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("cannot read manifest")
	}
	if json.Unmarshal(data, m) != nil || m.Version != 1 || m.Games == nil {
		return nil, fmt.Errorf("invalid seed manifest; preserve it for inspection rather than creating duplicates")
	}
	if m.APIURL != api {
		return nil, fmt.Errorf("manifest belongs to another API origin; use its original --api-url or a separate manifest")
	}
	for _, game := range m.Games {
		if game == nil || game.Players == nil || (game.ID != "" && (!identifier(game.ID) || !identifier(game.Invitation) || game.Owner.Code == "")) {
			return nil, fmt.Errorf("incomplete seed manifest; preserve it for inspection")
		}
		for _, player := range game.Players {
			if player.ID != "" && !identifier(player.ID) {
				return nil, fmt.Errorf("invalid player identifier in seed manifest")
			}
		}
	}
	return m, nil
}

// Same-directory rename keeps the old complete checkpoint until the new one is durable.
func saveManifest(path string, m *manifest) error {
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return fmt.Errorf("cannot encode manifest")
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".dev-seed-*.tmp")
	if err != nil {
		return fmt.Errorf("cannot create private manifest checkpoint")
	}
	name := f.Name()
	defer os.Remove(name)
	ok := false
	defer func() {
		if !ok {
			_ = f.Close()
		}
	}()
	if f.Chmod(0600) != nil {
		return fmt.Errorf("cannot restrict manifest checkpoint permissions")
	}
	if _, err = f.Write(append(data, '\n')); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	ok = true
	if err != nil {
		return fmt.Errorf("cannot finish manifest checkpoint")
	}
	if os.Rename(name, path) != nil {
		return fmt.Errorf("cannot replace manifest atomically")
	}
	return nil
}
