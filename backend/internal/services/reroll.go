package services

import (
	"context"
	"errors"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

var (
	// ErrRerollUnavailable: rerolls only exist while a game is active, for a
	// living participant.
	ErrRerollUnavailable = errors.New("Targets and missions can only be rerolled while the game is active")
	// ErrRerollImpossible: no different valid arrangement exists.
	ErrRerollImpossible = errors.New("There is no different valid target for this player right now")
)

// rerollPendingError is an ErrPendingElimination that names who still has to
// answer. It is only ever returned to the organizer.
type rerollPendingError struct{ name string }

func (e rerollPendingError) Error() string        { return "Wait until " + e.name + " has answered" }
func (e rerollPendingError) Is(target error) bool { return target == ErrPendingElimination }

// pendingClaimBy returns the claim victim's name when killerID has a pending
// elimination claim.
func pendingClaimBy(g *models.Game, killerID string) (string, bool) {
	for _, c := range g.Eliminations {
		if c.Status != "pending" || c.KillerID != killerID {
			continue
		}
		for _, p := range g.Players {
			if p.ID == c.VictimID {
				return p.Name, true
			}
		}
		return "the other player", true
	}
	return "", false
}

func firstPending(g *models.Game, killerIDs ...string) error {
	for _, id := range killerIDs {
		if name, ok := pendingClaimBy(g, id); ok {
			return rerollPendingError{name}
		}
	}
	return nil
}

// RerollPlayer is the organizer's safety valve for one player X. X keeps their
// hunter; X's victim B is moved to a random team-safe place elsewhere in the
// living circle, so exactly three victims change: X (to B's old victim), B's
// new hunter (to B) and B (to B's new victim). X also gets a new mission. In a
// team game with no safe circle (fallback targeting) X instead gets a
// different least-hunted opponent. Everything is one revision-checked write.
func (s *GameService) RerollPlayer(ctx context.Context, a models.Access, playerID string) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if g.Status != "active" {
			return ErrRerollUnavailable
		}
		known := false
		for i := range g.Players {
			known = known || g.Players[i].ID == playerID
		}
		if !known {
			return ErrNotFound
		}
		x := livingPlayer(g, playerID)
		if x == nil {
			return ErrRerollUnavailable
		}
		now := s.now()
		var changed []*models.Player
		var err error
		if circle := livingCircle(g); circle != nil && (g.Mode != models.ModeTeam || circleIsSafe(g, circle)) {
			changed, err = rerollInCircle(g, x, circle)
		} else {
			changed, err = rerollFallback(g, x)
		}
		if err != nil {
			return err
		}
		if err := rerollMission(g, x); err != nil {
			return err
		}
		for _, p := range changed {
			p.AssignmentChangedAt = &now
		}
		cancelEliminations(g, now)
		return nil
	})
	return err
}

// rerollInCircle moves x's victim to a random safe place and returns the three
// players whose victim changed.
func rerollInCircle(g *models.Game, x *models.Player, circle []int) ([]*models.Player, error) {
	n := len(circle)
	pos := -1
	for i, idx := range circle {
		if g.Players[idx].ID == x.ID {
			pos = i
		}
	}
	at := func(k int) *models.Player { return &g.Players[circle[((pos+k)%n+n)%n]] }
	if n < 4 {
		return nil, ErrRerollImpossible
	}
	hunter, b, c := at(-1), at(1), at(2)
	if circleKey(g, x) == circleKey(g, c) {
		return nil, ErrRerollImpossible
	}
	if err := firstPending(g, x.ID, b.ID); err != nil {
		return nil, err
	}
	// The circle without b, starting at c and ending at x. A new place is an
	// edge u->v of it, except x's own edges (x keeps its hunter, and the edge
	// x->c is where b came from).
	rest := make([]*models.Player, 0, n-1)
	for k := 2; k < n; k++ {
		rest = append(rest, at(k))
	}
	rest = append(rest, x)
	type slot struct{ u, v *models.Player }
	var safe []slot
	var pending error
	for k := 0; k < len(rest)-2; k++ {
		u, v := rest[k], rest[k+1]
		if u.ID == hunter.ID {
			continue
		}
		if circleKey(g, u) == circleKey(g, b) || circleKey(g, v) == circleKey(g, b) {
			continue
		}
		if err := firstPending(g, u.ID); err != nil {
			pending = err
			continue
		}
		safe = append(safe, slot{u, v})
	}
	if len(safe) == 0 {
		if pending != nil {
			return nil, pending
		}
		return nil, ErrRerollImpossible
	}
	pick := safe[victimIntn(len(safe))]
	x.VictimID = c.ID
	pick.u.VictimID = b.ID
	b.VictimID = pick.v.ID
	return []*models.Player{x, pick.u, b}, nil
}

// rerollFallback gives x a different living opponent with the fewest hunters
// (ties: lowest player number), the same rule as assignFallbackTargets.
func rerollFallback(g *models.Game, x *models.Player) ([]*models.Player, error) {
	if err := firstPending(g, x.ID); err != nil {
		return nil, err
	}
	hunters := map[string]int{}
	for i := range g.Players {
		if p := &g.Players[i]; p.ID != x.ID && stillPlaying(p) && validTarget(g, p) {
			hunters[p.VictimID]++
		}
	}
	var best *models.Player
	for i := range g.Players {
		cand := &g.Players[i]
		if !stillPlaying(cand) || cand.ID == x.ID || cand.ID == x.VictimID || circleKey(g, cand) == circleKey(g, x) {
			continue
		}
		if best == nil || hunters[cand.ID] < hunters[best.ID] ||
			(hunters[cand.ID] == hunters[best.ID] && cand.Number < best.Number) {
			best = cand
		}
	}
	if best == nil {
		return nil, ErrRerollImpossible
	}
	x.VictimID = best.ID
	return []*models.Player{x}, nil
}

// rerollMission gives p a mission from the enabled pool, preferring one no
// living player holds and always a different one when the pool allows.
func rerollMission(g *models.Game, p *models.Player) error {
	held := map[string]bool{}
	for i := range g.Players {
		if q := &g.Players[i]; stillPlaying(q) {
			held[q.Mission] = true
		}
	}
	var fresh, other, all []string
	for _, m := range g.Missions {
		if !m.Enabled {
			continue
		}
		all = append(all, m.Text)
		if m.Text != p.Mission {
			other = append(other, m.Text)
			if !held[m.Text] {
				fresh = append(fresh, m.Text)
			}
		}
	}
	for _, pool := range [][]string{fresh, other, all} {
		if len(pool) > 0 {
			p.Mission = pool[victimIntn(len(pool))]
			return nil
		}
	}
	return ErrNoMissions
}

// RerollAll re-deals the whole living circle (team-safe, with the same
// fallback as elimination repair when no safe circle exists) and every living
// player's mission, in one revision-checked write.
func (s *GameService) RerollAll(ctx context.Context, a models.Access) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if g.Status != "active" {
			return ErrRerollUnavailable
		}
		var living []int
		for i := range g.Players {
			if stillPlaying(&g.Players[i]) {
				living = append(living, i)
				if err := firstPending(g, g.Players[i].ID); err != nil {
					return err
				}
			}
		}
		if len(living) < 2 {
			return ErrRerollImpossible
		}
		now := s.now()
		circle, err := arrangeCircle(g, append([]int(nil), living...))
		if err != nil && !errors.Is(err, ErrNoValidAssignment) {
			return err
		}
		for _, i := range living {
			g.Players[i].VictimID = ""
		}
		if err != nil {
			assignFallbackTargets(g)
		} else {
			linkCircle(g, circle)
		}
		if err := dealMissions(g, stillPlaying); err != nil {
			return err
		}
		for _, i := range living {
			g.Players[i].AssignmentChangedAt = &now
		}
		cancelEliminations(g, now)
		return nil
	})
	return err
}
