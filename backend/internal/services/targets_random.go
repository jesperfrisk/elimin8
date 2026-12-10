package services

import (
	"context"
	"sort"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

// Random target mode (#174): every living player has one random target, and
// several hunters may share one. A player may have no hunter. The victim chain
// is therefore not a circle, so none of the circle code in victims.go applies.

// maxRandomHunters is how many hunters one player gets at most, whenever the
// deal allows it. A small team facing a large one can end up with more.
const maxRandomHunters = 3

func randomTargets(g *models.Game) bool { return g.TargetMode == models.TargetsRandom }

// SetSettings changes the game mode and/or the target mode; nil leaves a value
// as it is. Organizer only and only in the lobby.
func (s *GameService) SetSettings(ctx context.Context, a models.Access, mode *models.GameMode, targets *models.TargetMode) error {
	if mode == nil && targets == nil {
		return ErrInvalid
	}
	if mode != nil && *mode != models.ModeIndividual && *mode != models.ModeTeam {
		return ErrInvalid
	}
	if targets != nil && *targets != models.TargetsCircle && *targets != models.TargetsRandom {
		return ErrInvalid
	}
	_, err := s.mutate(ctx, a.GameID, func(g *models.Game) error {
		if err := lobbyOrganizer(g, a); err != nil {
			return err
		}
		if mode != nil {
			g.Mode = *mode
		}
		if targets != nil {
			g.TargetMode = *targets
		}
		return nil
	})
	return err
}

// possibleTargets are the living players (before the start: the joined ones)
// p may hunt: never p and never a teammate.
func possibleTargets(g *models.Game, p *models.Player) []*models.Player {
	var out []*models.Player
	for i := range g.Players {
		if c := &g.Players[i]; assignable(g, c) && c.ID != p.ID && circleKey(g, c) != circleKey(g, p) {
			out = append(out, c)
		}
	}
	return out
}

// hunterCounts is how many living players other than p hunt each target.
func hunterCounts(g *models.Game, p *models.Player) map[string]int {
	hunters := map[string]int{}
	for i := range g.Players {
		if h := &g.Players[i]; h.ID != p.ID && assignable(g, h) {
			hunters[h.VictimID]++
		}
	}
	return hunters
}

// randomTarget picks a random target for p, or "" when p has nobody to hunt.
// It avoids the player named avoid, then players who already have the most
// hunters allowed, whenever there is anybody else.
func randomTarget(g *models.Game, p *models.Player, avoid string) string {
	hunters := hunterCounts(g, p)
	var all, free, other, best []*models.Player
	all = possibleTargets(g, p)
	for _, c := range all {
		room, different := hunters[c.ID] < maxRandomHunters, c.ID != avoid
		if room {
			free = append(free, c)
		}
		if different {
			other = append(other, c)
		}
		if room && different {
			best = append(best, c)
		}
	}
	// The hunter limit is worth more than getting somebody new.
	for _, pool := range [][]*models.Player{best, free, other, all} {
		if len(pool) > 0 {
			return pool[victimIntn(len(pool))].ID
		}
	}
	return ""
}

// dealRandomTargets gives every given player (indexes into g.Players) a new
// random target, a different one than now where possible. Players with the
// fewest possible targets choose first, so the hunter limit holds whenever the
// teams allow it.
func dealRandomTargets(g *models.Game, participants []int) {
	order := append([]int(nil), participants...)
	shuffle(order)
	choices, current := map[int]int{}, map[int]string{}
	for _, i := range order {
		choices[i] = len(possibleTargets(g, &g.Players[i]))
		current[i] = g.Players[i].VictimID
	}
	sort.SliceStable(order, func(a, b int) bool { return choices[order[a]] < choices[order[b]] })
	for _, i := range order {
		g.Players[i].VictimID = ""
	}
	for _, i := range order {
		g.Players[i].VictimID = randomTarget(g, &g.Players[i], current[i])
	}
}

// retargetRandom gives every living hunter whose target is gone a new random
// one. They keep their mission and get the "new target" notice.
func retargetRandom(g *models.Game, now time.Time) {
	for i := range g.Players {
		p := &g.Players[i]
		if stillPlaying(p) && !validTarget(g, p) {
			p.VictimID = randomTarget(g, p, "")
			p.AssignmentChangedAt = &now
		}
	}
}

// rerollRandom gives x a different random target; nobody else is affected.
func rerollRandom(g *models.Game, x *models.Player) ([]*models.Player, error) {
	if err := firstPending(g, x.ID); err != nil {
		return nil, err
	}
	hunters := hunterCounts(g, x)
	var other, free []string
	for _, c := range possibleTargets(g, x) {
		if c.ID == x.VictimID {
			continue
		}
		other = append(other, c.ID)
		if hunters[c.ID] < maxRandomHunters {
			free = append(free, c.ID)
		}
	}
	if len(other) == 0 {
		return nil, ErrRerollImpossible
	}
	if len(free) == 0 {
		free = other
	}
	x.VictimID = free[victimIntn(len(free))]
	return []*models.Player{x}, nil
}
