package main

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
)

type seeder struct {
	api      *apiClient
	manifest *manifest
	path     string
}

func (s *seeder) save() error { return saveManifest(s.path, s.manifest) }

func (s *seeder) seed(ctx context.Context) error {
	for _, data := range examples {
		g := s.manifest.Games[data.key]
		if g == nil {
			g = &seedGame{Players: map[string]credential{}}
			s.manifest.Games[data.key] = g
		}
		view, err := s.ensureGame(ctx, data, g)
		if err != nil {
			return fmt.Errorf("%s: %w", data.name, err)
		}
		if view.Status != "lobby" {
			return fmt.Errorf("%s is no longer a lobby; preserving it rather than creating another example", data.name)
		}
		for _, name := range data.names {
			if err := s.ensurePlayer(ctx, g, view, name); err != nil {
				return fmt.Errorf("%s: %w", data.name, err)
			}
			view, err = s.ownerView(ctx, g)
			if err != nil {
				return err
			}
		}
		if err := s.ensurePhotos(ctx, g, view); err != nil {
			return err
		}
		view, err = s.ownerView(ctx, g)
		if err != nil {
			return err
		}
		if err := s.ensureMissions(ctx, g, view, data); err != nil {
			return err
		}
		view, err = s.ownerView(ctx, g)
		if err != nil {
			return err
		}
		if err := s.ensureTeams(ctx, g, view, data); err != nil {
			return err
		}
	}
	return s.save()
}

func gamePath(g *seedGame) string { return "/api/games/" + g.ID }

func (s *seeder) ownerView(ctx context.Context, g *seedGame) (gameView, error) {
	var view gameView
	err := s.api.call(ctx, http.MethodGet, gamePath(g), g.Owner.Token, nil, &view)
	if statusIs(err, http.StatusUnauthorized) {
		var access admission
		err = s.api.call(ctx, http.MethodPost, "/api/access", "", map[string]string{"invitationCode": g.Invitation, "code": g.Owner.Code, "role": "organizer"}, &access)
		if err == nil {
			if access.Token == "" || access.Game.ID != g.ID {
				return view, fmt.Errorf("organizer recovery returned an unexpected identity")
			}
			g.Owner.Token = access.Token
			if err = s.save(); err != nil {
				return view, err
			}
			view = access.Game
		}
	}
	return view, err
}

func (s *seeder) ensureGame(ctx context.Context, data example, g *seedGame) (gameView, error) {
	if g.ID != "" {
		view, err := s.ownerView(ctx, g)
		if err == nil {
			if view.ID != g.ID || view.InvitationCode != g.Invitation {
				return view, fmt.Errorf("saved game identity does not match the API")
			}
			return view, nil
		}
		// A rejected old credential is not proof of a reset. Only the public board
		// positively returning 404 permits replacing this manifest's stale record.
		if statusIs(err, 401) || statusIs(err, 404) {
			var board any
			missing := s.api.call(ctx, http.MethodGet, "/api/board/"+g.ID, "", nil, &board)
			if statusIs(missing, 404) {
				*g = seedGame{Players: map[string]credential{}}
				if err := s.save(); err != nil {
					return gameView{}, err
				}
			} else {
				return view, fmt.Errorf("saved organizer access failed; game absence was not confirmed, so no replacement was created")
			}
		} else {
			return view, err
		}
	}
	if g.Pending != nil {
		return gameView{}, fmt.Errorf("a previous game creation has an unknown outcome; inspect the manifest and local game before clearing its pending intent (the API has no creation idempotency key)")
	}
	g.Pending = &pendingIntent{Kind: "create"}
	if err := s.save(); err != nil {
		return gameView{}, err
	}
	var access admission
	err := s.api.call(ctx, http.MethodPost, "/api/games", "", map[string]string{"name": data.name, "description": "Explicitly generated development example; safe to explore."}, &access)
	if err != nil {
		if failure, ok := err.(*apiFailure); ok && failure.status >= 400 && failure.status < 500 {
			g.Pending = nil
			if saveErr := s.save(); saveErr != nil {
				return gameView{}, saveErr
			}
		}
		return gameView{}, err
	}
	if access.Token == "" || access.ManagementCode == "" || !identifier(access.Game.ID) || !identifier(access.Game.InvitationCode) {
		return gameView{}, fmt.Errorf("creation returned an incomplete admission; pending intent retained")
	}
	g.ID, g.Invitation = access.Game.ID, access.Game.InvitationCode
	g.Owner = credential{Token: access.Token, Code: access.ManagementCode}
	g.Pending = nil
	return access.Game, s.save()
}

func findPlayer(view gameView, id, name string) *playerView {
	for _, p := range view.Players {
		if (id != "" && p.ID == id) || (id == "" && p.Name == name) {
			return &p
		}
	}
	return nil
}

func (s *seeder) ensurePlayer(ctx context.Context, g *seedGame, view gameView, name string) error {
	stored, known := g.Players[name]
	if known && stored.Code != "" {
		if stored.ID == "" {
			var access admission
			if err := s.api.call(ctx, http.MethodPost, "/api/access", "", map[string]string{"invitationCode": g.Invitation, "code": stored.Code, "role": "player"}, &access); err != nil {
				return err
			}
			if access.Token == "" || access.Game.ID != g.ID || access.Game.Me == nil || !identifier(access.Game.Me.ID) || access.Game.Me.Name != name {
				return fmt.Errorf("incomplete registration recovery returned an unexpected identity")
			}
			stored.ID, stored.Token = access.Game.Me.ID, access.Token
			g.Players[name] = stored
			return s.save()
		}
		player := findPlayer(view, stored.ID, "")
		if player == nil || player.Name != name || player.JoinedAt == nil {
			return fmt.Errorf("a saved seed player was changed or removed; preserving the lobby")
		}
		var own gameView
		err := s.api.call(ctx, http.MethodGet, gamePath(g), stored.Token, nil, &own)
		if statusIs(err, 401) {
			var admission admission
			err = s.api.call(ctx, http.MethodPost, "/api/access", "", map[string]string{"invitationCode": g.Invitation, "code": stored.Code, "role": "player"}, &admission)
			own = admission.Game
			stored.Token = admission.Token
		}
		if err != nil {
			return fmt.Errorf("saved player recovery failed: %w", err)
		}
		if own.ID != g.ID || own.Me == nil || own.Me.ID != stored.ID || stored.Token == "" {
			return fmt.Errorf("player recovery returned an unexpected identity")
		}
		g.Players[name] = stored
		return s.save()
	}
	if g.Pending != nil && g.Pending.Kind != "join" && g.Pending.Kind != "reset" {
		return fmt.Errorf("unexpected pending operation; preserve the manifest for inspection")
	}
	if g.Pending != nil && g.Pending.Name != name {
		return fmt.Errorf("pending player does not match the expected seed dataset")
	}
	if player := findPlayer(view, "", name); player != nil {
		if g.Pending == nil {
			return fmt.Errorf("a seed display name already exists without recorded ownership; it was not reclaimed")
		}
		// Only a durable intent written while this name was absent permits recovery
		// of an uncertain self-join. Never reclaim an arbitrary matching name.
		if player.JoinedAt == nil {
			return fmt.Errorf("pending self-join matches an unjoined legacy player; it was not reclaimed")
		}
		stored.ID = player.ID
		g.Players[name] = stored
		g.Pending = &pendingIntent{Kind: "reset", Name: name}
		if err := s.save(); err != nil {
			return err
		}
		var issued struct{ ID, Code string }
		if err := s.api.call(ctx, http.MethodPost, gamePath(g)+"/players/"+stored.ID+"/code", g.Owner.Token, nil, &issued); err != nil {
			return err
		}
		if issued.Code == "" || issued.ID != stored.ID {
			return fmt.Errorf("reset returned an incomplete recovery code; intent retained")
		}
		stored.Code = issued.Code
		g.Players[name] = stored
		g.Pending = nil
		if err := s.save(); err != nil {
			return err
		}
		return s.ensurePlayer(ctx, g, view, name)
	}
	wasPending := g.Pending != nil
	g.Pending = &pendingIntent{Kind: "join", Name: name}
	if err := s.save(); err != nil {
		return err
	}
	var joined admission
	firstName, lastName := splitName(name)
	err := s.api.call(ctx, http.MethodPost, "/api/join", "", map[string]string{"invitationCode": g.Invitation, "firstName": firstName, "lastName": lastName}, &joined)
	if failure, ok := err.(*apiFailure); ok && failure.code == "registration_incomplete" && failure.recoveryCode != "" {
		// The server committed registration and supplied the otherwise once-only code.
		// Persist it before asking for a separate admission, never include it in an error.
		g.Players[name] = credential{Code: failure.recoveryCode}
		g.Pending = nil
		if saveErr := s.save(); saveErr != nil {
			return saveErr
		}
		return s.ensurePlayer(ctx, g, view, name)
	}
	if err != nil {
		if failure, ok := err.(*apiFailure); ok && failure.status >= 400 && failure.status < 500 && !wasPending {
			g.Pending = nil
			if saveErr := s.save(); saveErr != nil {
				return saveErr
			}
		}
		return err
	}
	if joined.Token == "" || joined.RecoveryCode == "" || joined.Game.ID != g.ID || joined.Game.Me == nil || !identifier(joined.Game.Me.ID) || joined.Game.Me.Name != name {
		return fmt.Errorf("join returned an incomplete admission; pending intent retained")
	}
	g.Players[name] = credential{ID: joined.Game.Me.ID, Token: joined.Token, Code: joined.RecoveryCode}
	g.Pending = nil
	return s.save()
}

func (s *seeder) ensureMissions(ctx context.Context, g *seedGame, view gameView, data example) error {
	for _, text := range data.missions {
		var existing *missionView
		for _, mission := range view.Missions {
			if mission.Text == text {
				existing = &mission
				if mission.Enabled {
					break
				}
			}
		}
		if existing != nil {
			if g.Pending != nil && g.Pending.Kind == "mission" && g.Pending.Name == text {
				g.Pending = nil
				if err := s.save(); err != nil {
					return err
				}
			}
			if !existing.Enabled {
				if err := s.api.call(ctx, http.MethodPatch, gamePath(g)+"/missions/"+existing.ID, g.Owner.Token, map[string]bool{"enabled": true}, nil); err != nil {
					return err
				}
			}
			continue
		}
		if g.Pending != nil {
			return fmt.Errorf("a mission addition has an unknown outcome; inspect the saved lobby before clearing its pending intent")
		}
		g.Pending = &pendingIntent{Kind: "mission", Name: text}
		if err := s.save(); err != nil {
			return err
		}
		if err := s.api.call(ctx, http.MethodPost, gamePath(g)+"/missions", g.Owner.Token, map[string]any{"texts": []string{text}}, nil); err != nil {
			if failure, ok := err.(*apiFailure); ok && failure.status >= 400 && failure.status < 500 {
				g.Pending = nil
				if saveErr := s.save(); saveErr != nil {
					return saveErr
				}
			}
			return err
		}
		g.Pending = nil
		if err := s.save(); err != nil {
			return err
		}
		// Reconcile a lost mission response by exact text; never blindly replay
		// an uncertain addition that has not appeared in the organizer view.
	}
	return nil
}

func (s *seeder) ensureTeams(ctx context.Context, g *seedGame, view gameView, data example) error {
	if data.mode != "team" {
		if view.Mode != "" && view.Mode != "individual" {
			return fmt.Errorf("individual example mode was changed; preserving it")
		}
		return nil
	}
	if view.Mode != "team" {
		if err := s.api.call(ctx, http.MethodPatch, gamePath(g)+"/settings", g.Owner.Token, map[string]string{"mode": "team"}, nil); err != nil {
			return err
		}
	}
	desired := []teamView{{Name: "Sunflowers"}, {Name: "Meadow Crew"}}
	for i, name := range data.names {
		desired[i%2].PlayerIDs = append(desired[i%2].PlayerIDs, g.Players[name].ID)
	}
	if len(view.Teams) != 0 {
		if len(view.Teams) != len(desired) {
			return fmt.Errorf("seed team setup was changed; preserving existing teams")
		}
		for i, team := range view.Teams {
			actual, want := slices.Clone(team.PlayerIDs), slices.Clone(desired[i].PlayerIDs)
			slices.Sort(actual)
			slices.Sort(want)
			if team.Name != desired[i].Name || !slices.Equal(actual, want) {
				return fmt.Errorf("seed team setup was changed; preserving existing teams")
			}
		}
		return nil
	}
	return s.api.call(ctx, http.MethodPut, gamePath(g)+"/teams", g.Owner.Token, map[string]any{"teams": desired}, nil)
}

// splitName turns a seed player's "First Last" display name into the join
// API's two required fields, splitting on the first space.
func splitName(name string) (first, last string) {
	first, last, _ = strings.Cut(strings.TrimSpace(name), " ")
	return first, strings.TrimSpace(last)
}
