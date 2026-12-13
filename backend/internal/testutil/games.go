// Package testutil supplies an isolated, optimistic-concurrency repository for tests.
package testutil

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

type Memory struct {
	mu         sync.Mutex
	Games      map[string]*models.Game
	Access     map[string]models.Access
	Sessions   map[string]models.PlayerSession
	BeforeSave func(*models.Game)
}

func NewMemory() *Memory {
	return &Memory{Games: map[string]*models.Game{}, Access: map[string]models.Access{}}
}
func clone(g *models.Game) *models.Game {
	data, _ := json.Marshal(g)
	var result models.Game
	_ = json.Unmarshal(data, &result)
	// Mission snapshots are json:"-" (private); bson persists them in production.
	for i := range g.Eliminations {
		if i < len(result.Eliminations) {
			result.Eliminations[i].Mission = g.Eliminations[i].Mission
		}
	}
	return &result
}
func (m *Memory) Insert(_ context.Context, g *models.Game) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, existing := range m.Games {
		if existing.InvitationCode == g.InvitationCode {
			return services.ErrConflict
		}
	}
	m.Games[g.ID] = clone(g)
	return nil
}
func (m *Memory) Get(_ context.Context, id string) (*models.Game, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	g, ok := m.Games[id]
	if !ok {
		return nil, services.ErrNotFound
	}
	return clone(g), nil
}
func (m *Memory) ByCode(_ context.Context, code string) (*models.Game, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, g := range m.Games {
		if g.InvitationCode == code {
			return clone(g), nil
		}
	}
	return nil, services.ErrNotFound
}
func (m *Memory) Save(_ context.Context, g *models.Game, previous int64) error {
	if m.BeforeSave != nil {
		m.BeforeSave(g)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	existing, ok := m.Games[g.ID]
	if !ok || existing.Revision != previous {
		return services.ErrConflict
	}
	copy := clone(g)
	copy.PublishedRevision = existing.PublishedRevision
	m.Games[g.ID] = copy
	return nil
}
func (m *Memory) DueTimers(_ context.Context, now time.Time) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var ids []string
	for id, g := range m.Games {
		timerDue := g.Timer != nil && g.Timer.EndsAt != nil && !now.Before(*g.Timer.EndsAt)
		roundDue := g.Rounds != nil && g.Rounds.Minutes != nil && g.Rounds.EndsAt != nil && !now.Before(*g.Rounds.EndsAt)
		shotDue := g.Roulette != nil && g.Roulette.NextDueAt != nil && !now.Before(*g.Roulette.NextDueAt)
		if g.Status == "active" && (timerDue || roundDue || shotDue) {
			ids = append(ids, id)
		}
	}
	return ids, nil
}
func (m *Memory) PutAccess(_ context.Context, a models.Access) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.Access[a.Hash] = a
	return nil
}
func (m *Memory) GetAccess(_ context.Context, hash string) (models.Access, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	a, ok := m.Access[hash]
	if !ok {
		return a, services.ErrNotFound
	}
	return a, nil
}

func (m *Memory) PutPlayerSession(_ context.Context, session models.PlayerSession) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.Sessions == nil {
		m.Sessions = map[string]models.PlayerSession{}
	}
	if _, exists := m.Sessions[session.Hash]; exists {
		return services.ErrConflict
	}
	m.Sessions[session.Hash] = session
	return nil
}

func (m *Memory) GetPlayerSession(_ context.Context, hash string) (models.PlayerSession, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	session, ok := m.Sessions[hash]
	if !ok {
		return session, services.ErrNotFound
	}
	return session, nil
}

func (m *Memory) DeletePlayerSession(_ context.Context, hash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.Sessions, hash)
	return nil
}

func (m *Memory) RevokePlayerSession(_ context.Context, hash string, now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	session, exists := m.Sessions[hash]
	if exists && session.RevokedAt == nil {
		session.RevokedAt = &now
		m.Sessions[hash] = session
	}
	return nil
}

func (m *Memory) BindAccessSession(_ context.Context, accessHash, sessionHash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	a, exists := m.Access[accessHash]
	if !exists || a.SessionHash != "" {
		return services.ErrUnauthorized
	}
	a.SessionHash = sessionHash
	m.Access[accessHash] = a
	return nil
}

// PhotographJoined gives every joined player of the game a placeholder photo
// id, for tests that need photos present. Starting no longer requires photos
// (#146), so most tests need not call it.
func (m *Memory) PhotographJoined(gameID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	g, ok := m.Games[gameID]
	if !ok {
		return
	}
	for i := range g.Players {
		if g.Players[i].JoinedAt != nil && g.Players[i].PhotoID == "" {
			g.Players[i].PhotoID = "test-photo-" + g.Players[i].ID
		}
	}
}
