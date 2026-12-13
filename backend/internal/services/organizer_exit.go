package services

import (
	"context"
	"errors"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

var (
	// ErrNotActive: eliminating a player only exists in a running game (409).
	ErrNotActive = errors.New("Players can only be eliminated while the game is active")
	// ErrNotPlaying: the player is already out of the game (409).
	ErrNotPlaying = errors.New("This player is already out of the game")
)

// EliminatePlayer is the organizer's "eliminate this player" action during an
// active game. It works exactly like RemovePlayer in a running game (the hunter
// inherits the victim and mission, nobody is credited with a kill, the winner
// check and circle repair run) and differs only in the resulting status:
// "eliminated" instead of "withdrawn". Outside an active game it is a conflict
// (409), like a reroll.
func (s *GameService) EliminatePlayer(ctx context.Context, a models.Access, playerID string) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		switch g.Status {
		case "active":
			return organizerExit(g, playerID, s.now(), true)
		}
		return ErrNotActive
	})
	return err
}

// organizerExit takes one living player out of an active game on the
// organizer's say-so. The record is kept and marked (RemovedByOrganizer) so the
// player's own view and the results can say what happened. It reuses the
// confirmed-withdrawal semantics: whoever hunts the player inherits their
// victim and mission (withdrawPlayer-style, no kill), settleAfterTransfer then
// decides the winner or repairs the circle (fallback targeting included), and
// pending claims involving the player are cancelled without a kill. Every
// hunter whose target or mission changed gets AssignmentChangedAt, the same
// notice a reroll leaves. Everything happens in the caller's single mutate.
func organizerExit(g *models.Game, playerID string, now time.Time, eliminate bool) error {
	var leaver *models.Player
	for i := range g.Players {
		if g.Players[i].ID == playerID {
			leaver = &g.Players[i]
		}
	}
	if leaver == nil {
		return ErrNotFound
	}
	if !stillPlaying(leaver) {
		return ErrNotPlaying
	}
	leaver.RemovedByOrganizer = true
	exitWithoutKill(g, leaver, now, eliminate)
	return nil
}

// exitWithoutKill takes a living player out with no kill credited: an
// organizer removal or elimination, or a Russian roulette hit.
func exitWithoutKill(g *models.Game, leaver *models.Player, now time.Time, eliminate bool) {
	type assignment struct{ victim, mission string }
	before := map[string]assignment{}
	for i := range g.Players {
		if p := &g.Players[i]; stillPlaying(p) && p.ID != leaver.ID {
			before[p.ID] = assignment{p.VictimID, p.Mission}
		}
	}

	// In a circle exactly one living player hunts the leaver; in fallback
	// targeting there can be none or several. The first hunter inherits, and
	// settleAfterTransfer re-targets any other hunter left with a dead victim.
	var hunter *models.Player
	for i := range g.Players {
		if p := &g.Players[i]; stillPlaying(p) && p.ID != leaver.ID && p.VictimID == leaver.ID {
			hunter = p
			break
		}
	}
	// Random target mode: nobody inherits, settleAfterTransfer re-targets them all.
	if hunter != nil && !randomTargets(g) {
		hunter.VictimID, hunter.Mission = leaver.VictimID, leaver.Mission
	}
	if eliminate {
		leaver.EliminatedAt = &now
	} else {
		leaver.WithdrawnAt = &now
	}
	leaver.VictimID, leaver.Mission = "", ""
	g.Withdrawals = pendingWithdrawalsExcept(g, leaver.ID, now)
	settleAfterTransfer(g, now)
	cancelEliminations(g, now)

	if g.Status != "active" { // the game just ended: nobody has a target any more
		return
	}
	for i := range g.Players {
		p := &g.Players[i]
		if was, ok := before[p.ID]; ok && stillPlaying(p) && (p.VictimID != was.victim || p.Mission != was.mission) {
			p.AssignmentChangedAt = &now
		}
	}
}
