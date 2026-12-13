package services

import (
	"context"
	"errors"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

// MinBlackoutThreshold is the lowest "dark at X alive": with fewer than two
// players alive the game is over.
const MinBlackoutThreshold = 2

// ErrBlackoutNotActive: the board is only darkened or lit by hand during an
// active game (409).
var ErrBlackoutNotActive = errors.New("The board can only be darkened or lit while the game is active")

// BoardDark reports whether the live board is dark: everyone but the organizer
// must then be kept from learning who is alive. It is derived, never stored:
// the number of living players only falls, so a threshold once reached stays
// reached. The organizer's manual choice, if any, wins over the threshold. A
// game that is not active is never dark.
func BoardDark(g *models.Game) bool {
	if g.Status != "active" || g.Blackout == nil {
		return false
	}
	if g.Blackout.Override != nil {
		return *g.Blackout.Override
	}
	if g.Blackout.AliveThreshold == nil {
		return false
	}
	living := 0
	for i := range g.Players {
		if stillPlaying(&g.Players[i]) {
			living++
		}
	}
	return living <= *g.Blackout.AliveThreshold
}

// blackoutStyle is the configured style, defaulting to counts.
func blackoutStyle(g *models.Game) models.BlackoutStyle {
	if g.Blackout == nil || g.Blackout.Style == "" {
		return models.BlackoutCounts
	}
	return g.Blackout.Style
}

// blackoutView is the organizer's view of the setting and the current state.
func blackoutView(g *models.Game) *models.BlackoutView {
	v := &models.BlackoutView{Style: blackoutStyle(g), Dark: BoardDark(g)}
	if g.Blackout != nil {
		v.AliveThreshold = g.Blackout.AliveThreshold
	}
	return v
}

// SetBlackout saves the threshold (nil turns the automatic blackout off) and
// the style. Organizer only, before or during the game. Saving a different
// threshold drops an earlier manual choice, so the new threshold decides at
// once; changing only the style never darkens or lights the board.
func (s *GameService) SetBlackout(ctx context.Context, a models.Access, threshold *int, style models.BlackoutStyle) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	if threshold != nil && *threshold < MinBlackoutThreshold {
		return ErrInvalid
	}
	if style != models.BlackoutCounts && style != models.BlackoutBlack {
		return ErrInvalid
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if g.Status == "ended" {
			return ErrGameEnded
		}
		next := models.Blackout{AliveThreshold: threshold, Style: style}
		if g.Blackout != nil && sameThreshold(g.Blackout.AliveThreshold, threshold) {
			next.Override = g.Blackout.Override
		}
		g.Blackout = &next
		return nil
	})
	return err
}

// SetBoardDark is the organizer's manual switch during an active game. It wins
// over the threshold until a different threshold is saved.
func (s *GameService) SetBoardDark(ctx context.Context, a models.Access, dark bool) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if g.Status != "active" {
			return ErrBlackoutNotActive
		}
		if g.Blackout == nil {
			g.Blackout = &models.Blackout{Style: models.BlackoutCounts}
		}
		g.Blackout.Override = &dark
		return nil
	})
	return err
}

func sameThreshold(a, b *int) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
