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
// new hunter (to B) and B (to B's new victim). When that is impossible (always
// so in a 2-team game) B is swapped with a living teammate of B instead, which
// changes four victims. X also gets a new mission. In a team game with no safe
// circle (fallback targeting) X instead gets a different least-hunted
// opponent, and in random target mode a different random one. Everything is one revision-checked write.
func (s *GameService) RerollPlayer(ctx context.Context, a models.Access, playerID string) error {
	if a.PlayerID != "" {
		return ErrForbidden
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if g.Status != "active" {
			return ErrRerollUnavailable
		}
		if showRunning(g) {
			return ErrHuntPaused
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
		if randomTargets(g) {
			changed, err = rerollRandom(g, x)
		} else if circle := livingCircle(g); circle != nil && (g.Mode != models.ModeTeam || circleIsSafe(g, circle)) {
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

// rerollInCircle gives x a new victim inside the living circle and returns the
// players whose victim changed. First choice: move x's victim B to a random
// safe place elsewhere (three changes). When that is impossible (in a 2-team
// game always, because x's next-next victim is a teammate), swap B with a
// teammate D of B instead (four changes). It refuses only when both fail.
func rerollInCircle(g *models.Game, x *models.Player, circle []int) ([]*models.Player, error) {
	n := len(circle)
	pos := -1
	for i, idx := range circle {
		if g.Players[idx].ID == x.ID {
			pos = i
		}
	}
	if n < 4 {
		return nil, ErrRerollImpossible
	}
	// seq walks the circle from x: seq[0] = x, seq[1] = x's victim, ...,
	// seq[n-1] = x's hunter.
	seq := make([]*models.Player, n)
	for k := range seq {
		seq[k] = &g.Players[circle[(pos+k)%n]]
	}
	changed, moveErr := rerollMoveVictim(g, seq)
	if moveErr == nil {
		return changed, nil
	}
	changed, swapErr := rerollSwapWithTeammate(g, seq)
	if swapErr == nil {
		return changed, nil
	}
	// A pending claim is the more useful thing to tell the organizer.
	if errors.Is(moveErr, ErrPendingElimination) {
		return nil, moveErr
	}
	if errors.Is(swapErr, ErrPendingElimination) {
		return nil, swapErr
	}
	return nil, ErrRerollImpossible
}

// rerollMoveVictim moves x's victim b to a random safe place: x gets b's old
// victim c, b's new hunter gets b, and b gets that hunter's old victim.
func rerollMoveVictim(g *models.Game, seq []*models.Player) ([]*models.Player, error) {
	n := len(seq)
	x, b, c, hunter := seq[0], seq[1], seq[2], seq[n-1]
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
	rest = append(rest, seq[2:]...)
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

// rerollSwapWithTeammate swaps x's victim b with a random living teammate d of
// b (d is never x's hunter, so x keeps its hunter):
//
//	H -> x -> b -> c -> ... -> p -> d -> e   becomes
//	H -> x -> d -> c -> ... -> p -> b -> e
//
// b and d are interchangeable for team purposes, so every new neighbour pair
// already existed as an allowed pair: the circle stays one cycle and
// team-safe. Exactly four victims change: x, d, p (d's old hunter) and b. In
// an individual game nobody shares b's key, so there is no candidate.
func rerollSwapWithTeammate(g *models.Game, seq []*models.Player) ([]*models.Player, error) {
	n := len(seq)
	x, b := seq[0], seq[1]
	var cands []int
	var pending error
	for j := 2; j < n-1; j++ { // seq[n-1] is x's hunter
		d := seq[j]
		if circleKey(g, d) != circleKey(g, b) {
			continue
		}
		if err := firstPending(g, x.ID, b.ID, d.ID, seq[j-1].ID); err != nil {
			pending = err
			continue
		}
		cands = append(cands, j)
	}
	if len(cands) == 0 {
		if pending != nil {
			return nil, pending
		}
		return nil, ErrRerollImpossible
	}
	j := cands[victimIntn(len(cands))]
	next := append([]*models.Player(nil), seq...)
	next[1], next[j] = next[j], next[1]
	var changed []*models.Player
	for k, p := range next {
		if v := next[(k+1)%n]; p.VictimID != v.ID {
			changed = append(changed, p)
		}
	}
	for k, p := range next {
		p.VictimID = next[(k+1)%n].ID
	}
	return changed, nil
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
		if showRunning(g) {
			return ErrHuntPaused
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
		if err := redealTargets(g, living, 1); err != nil {
			return err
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

// redealTargets re-deals the target of every given living player (indexes into
// g.Players), following the game's target mode and team rules: a new random
// target each in random mode, otherwise a team-safe circle, with the same
// fallback as elimination repair when no safe circle exists. With tries > 1
// several circles are dealt and the one where the fewest players keep their
// current target wins, so a re-deal avoids the current target wherever it can.
func redealTargets(g *models.Game, living []int, tries int) error {
	if randomTargets(g) {
		dealRandomTargets(g, living) // already avoids the current target where it can
		return nil
	}
	current := make(map[int]string, len(living))
	for _, i := range living {
		current[i] = g.Players[i].VictimID
	}
	var best map[int]string
	bestKept := len(living) + 1
	for try := 0; try < tries; try++ {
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
		kept, dealt := 0, make(map[int]string, len(living))
		for _, i := range living {
			dealt[i] = g.Players[i].VictimID
			if dealt[i] == current[i] {
				kept++
			}
		}
		if kept < bestKept {
			best, bestKept = dealt, kept
		}
		if kept == 0 || errors.Is(err, ErrNoValidAssignment) {
			break // nothing better to find, or the fallback deal is not random
		}
	}
	for _, i := range living {
		g.Players[i].VictimID = best[i]
	}
	return nil
}
