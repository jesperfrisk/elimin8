package services

import (
	"context"
	"log/slog"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

// Rounds (#175): one shared clock that repeats for the whole game. When it
// reaches zero the chosen end-of-round effects happen by themselves, in one
// revision-checked write, and the next round starts. Expiry works like the game
// timer: lazily on every read and write (see mutate), plus the sweep.

const (
	MinRoundMinutes = 1
	MaxRoundMinutes = 240

	// avoidCurrentTries is how many circles are dealt at a round end to find one
	// where nobody keeps their current target. Most deals find one at once.
	avoidCurrentTries = 24
)

// roundsRunning reports whether the round clock is ticking.
func roundsRunning(g *models.Game) bool {
	r := g.Rounds
	return g.Status == "active" && r != nil && r.Minutes != nil && r.EndsAt != nil
}

// roundDue reports whether a running round's deadline has passed.
func roundDue(g *models.Game, now time.Time) bool {
	return roundsRunning(g) && !now.Before(*g.Rounds.EndsAt)
}

// roundLength is the length of the next round.
func roundLength(r *models.Rounds) time.Duration {
	return time.Duration(*r.Minutes) * time.Minute
}

// startRound begins the next round now.
func startRound(g *models.Game, now time.Time) {
	r := g.Rounds
	end := now.Add(roundLength(r))
	r.Number++
	r.StartedAt, r.EndsAt = &now, &end
}

// startRounds is called from the start path: round 1 begins with the game.
func startRounds(g *models.Game, now time.Time) {
	if g.Rounds != nil && g.Rounds.Minutes != nil {
		startRound(g, now)
	}
}

// SetRounds saves the round settings (minutes == nil turns rounds off).
// Organizer only, in the lobby or during the game. A new length applies from
// the next round and the reshuffle and roulette choices are read when the
// running round ends (switching roulette off during a show applies from the
// next round); turning rounds on during the game starts a round now and turning them
// off stops the clock.
func (s *GameService) SetRounds(ctx context.Context, a models.Access, minutes *int, reshuffleTargets, reshuffleMissions, roulette bool) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	if minutes != nil && (*minutes < MinRoundMinutes || *minutes > MaxRoundMinutes) {
		return ErrInvalid
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if g.Status == "ended" {
			return ErrGameEnded
		}
		next := models.Rounds{Minutes: minutes, ReshuffleTargets: reshuffleTargets, ReshuffleMissions: reshuffleMissions, Roulette: roulette}
		wasRunning := roundsRunning(g)
		if g.Rounds != nil {
			next.Number = g.Rounds.Number
			if minutes != nil {
				next.EndsAt, next.StartedAt = g.Rounds.EndsAt, g.Rounds.StartedAt
			}
		}
		g.Rounds = &next
		// During a roulette show the next round starts when the show is over.
		if minutes != nil && g.Status == "active" && !wasRunning && !showRunning(g) {
			startRound(g, s.now())
		}
		return nil
	})
	return err
}

// endRound applies one round end to g. Callers persist it with a
// revision-checked save, so a round ends exactly once, however many requests
// and sweeps notice it at the same moment. With roulette on, the show starts
// and the rest of the round end waits for it (see advanceRoulette).
func (s *GameService) endRound(g *models.Game, now time.Time) bool {
	if !roundDue(g, now) {
		return false
	}
	r := g.Rounds
	due := *r.EndsAt
	cancelPendingEliminations(g, due)
	if r.Roulette && startRoulette(g, due) {
		return true
	}
	s.finishRound(g, due, now)
	return true
}

// finishRound applies the reshuffles and starts the next round, following on
// from at (the deadline, or the end of the roulette show) unless the server was
// away so long that it would already be over: then it starts now.
func (s *GameService) finishRound(g *models.Game, at, now time.Time) {
	r := g.Rounds
	changed := false
	if r.ReshuffleTargets && reshuffleTargets(g) {
		changed = true
	}
	if r.ReshuffleMissions && reshuffleMissions(g) {
		changed = true
	}
	if changed {
		for i := range g.Players {
			if stillPlaying(&g.Players[i]) {
				g.Players[i].AssignmentChangedAt = &now
			}
		}
	}
	if r.Minutes == nil { // rounds were turned off during the roulette show
		r.EndsAt = nil
		return
	}
	start := at
	if !start.Add(roundLength(r)).After(now) {
		start = now
	}
	end := start.Add(roundLength(r))
	r.Number++
	r.StartedAt, r.EndsAt = &start, &end
}

// cancelPendingEliminations cancels every unanswered elimination report, also
// those that would still be valid: nobody is left holding a report across the
// round end. A late answer gets the same ErrElimination as for any cancelled one.
func cancelPendingEliminations(g *models.Game, at time.Time) {
	for i := range g.Eliminations {
		if claim := &g.Eliminations[i]; claim.Status == "pending" {
			claim.Status, claim.ResolvedAt = "cancelled", &at
		}
	}
}

// reshuffleTargets re-deals every living player's target, following the game's
// target mode and team rules and avoiding the current target where possible.
// It does nothing when fewer than two players are living.
func reshuffleTargets(g *models.Game) bool {
	var living []int
	for i := range g.Players {
		if stillPlaying(&g.Players[i]) {
			living = append(living, i)
		}
	}
	if len(living) < 2 {
		return false
	}
	before := make([]string, len(g.Players))
	for i := range g.Players {
		before[i] = g.Players[i].VictimID
	}
	if err := redealTargets(g, living, avoidCurrentTries); err != nil {
		slog.Warn("round end: reshuffling targets failed")
		for i := range g.Players {
			g.Players[i].VictimID = before[i]
		}
		return false
	}
	return true
}

// reshuffleMissions re-deals every living player's mission from the enabled
// pool (all enabled entries are used before any is reused). It does nothing,
// and leaves every mission as it is, when no mission is enabled.
func reshuffleMissions(g *models.Game) bool {
	enabled := false
	for _, m := range g.Missions {
		enabled = enabled || m.Enabled
	}
	if !enabled {
		return false
	}
	before := make([]string, len(g.Players))
	for i := range g.Players {
		before[i] = g.Players[i].Mission
	}
	if err := dealMissions(g, stillPlaying); err != nil {
		slog.Warn("round end: reshuffling missions failed")
		for i := range g.Players {
			g.Players[i].Mission = before[i]
		}
		return false
	}
	return true
}

// roundsView is the organizer's view of the settings.
func roundsView(g *models.Game) *models.RoundsView {
	v := &models.RoundsView{}
	if g.Rounds != nil {
		v.Minutes = g.Rounds.Minutes
		v.ReshuffleTargets, v.ReshuffleMissions = g.Rounds.ReshuffleTargets, g.Rounds.ReshuffleMissions
		v.Roulette = g.Rounds.Roulette
	}
	return v
}

// roundView is the running round for every role; nil when no round is running.
func roundView(g *models.Game, now time.Time) *models.RoundView {
	if !roundsRunning(g) {
		return nil
	}
	remaining := int64(g.Rounds.EndsAt.Sub(now).Seconds())
	if remaining < 0 {
		remaining = 0
	}
	return &models.RoundView{Number: g.Rounds.Number, EndsAt: *g.Rounds.EndsAt, RemainingSeconds: remaining}
}
