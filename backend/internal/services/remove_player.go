package services

import (
	"context"
	"fmt"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

// ErrPlayerRemoved is what a removed player's own credentials get: the
// organizer took them out of the lobby, so their tab can say so instead of
// just "sign in again". It is still an ErrUnauthorized (401), and it is only
// ever returned to the holder of a credential that was valid for that player,
// so it tells nobody anything about other players.
var ErrPlayerRemoved = fmt.Errorf("you were removed from this lobby: %w", ErrUnauthorized)

// playerExists reports whether the game still has a player with this id.
func playerExists(g *models.Game, id string) bool {
	for _, p := range g.Players {
		if p.ID == id {
			return true
		}
	}
	return false
}

// nextPlayerNumber is the display number for the next player added to the game.
// Numbers are never reused, so it is one past the highest number among the
// remaining players: with removals, len(Players)+1 would repeat a number.
func nextPlayerNumber(g *models.Game) int {
	highest := len(g.Players) // documents from before numbers existed have none
	for _, p := range g.Players {
		if p.Number > highest {
			highest = p.Number
		}
	}
	return highest + 1
}

// dropPlayer deletes a player from the roster and from every reference that
// names them (pending withdrawal requests). Team membership lives on the
// player (Player.TeamID), so it goes with the player. It returns the removed
// player. It is the shared building block for any removal: the lobby removal
// below calls it directly; an in-game removal (#167) must first repair the
// target circle and eliminations and then call it, or keep the player record
// and mark it instead.
func dropPlayer(g *models.Game, id string) (models.Player, bool) {
	for i, p := range g.Players {
		if p.ID != id {
			continue
		}
		g.Players = append(g.Players[:i:i], g.Players[i+1:]...)
		var withdrawals []models.Withdrawal
		for _, w := range g.Withdrawals {
			if w.PlayerID != id {
				withdrawals = append(withdrawals, w)
			}
		}
		g.Withdrawals = withdrawals
		return p, true
	}
	return models.Player{}, false
}

// RemovePlayer is the organizer's "remove this player" action. What removal
// means depends on the game status, so this is the single entry point that
// branches on it:
//
//   - lobby: the player is removed completely (roster, team, pending requests,
//     photo, access). Their tokens and remembered sign-ins stop working
//     because the player no longer exists in the game: every request is
//     re-validated against the freshly loaded game (see revalidatePlayer). The
//     person is not blocked and may join again with the lobby code.
//   - active: the player stays in the roster with status "withdrawn" and the
//     organizer marker; their hunter inherits their victim and mission and no
//     kill is credited (see organizerExit). EliminatePlayer is the sibling that
//     sets "eliminated" instead.
//   - ended: ErrGameEnded.
//
// All game changes are one revision-checked mutate (and its MQTT update). The
// photo object is deleted afterwards, best effort, like every photo replacement.
func (s *GameService) RemovePlayer(ctx context.Context, a models.Access, playerID string) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	var removed models.Player
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		switch g.Status {
		case "lobby":
			p, ok := dropPlayer(g, playerID)
			if !ok {
				return ErrNotFound
			}
			removed = p
			return nil
		case "active":
			return organizerExit(g, playerID, s.now(), false)
		case "ended":
			return ErrGameEnded
		}
		return ErrAlreadyStarted
	})
	if err != nil {
		return err
	}
	if removed.PhotoID != "" && s.DiscardPhoto != nil {
		s.DiscardPhoto(ctx, a.GameID, removed.PhotoID)
	}
	return nil
}
