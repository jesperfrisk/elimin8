package services

import "github.com/jesperfrisk/elimin8/backend/internal/models"

// hasInvalidAssignment reports whether a living hunter has no living victim or
// targets themselves or a teammate. Several hunters sharing one victim is valid.
func hasInvalidAssignment(g *models.Game) bool {
	for i := range g.Players {
		if p := &g.Players[i]; stillPlaying(p) && !validTarget(g, p) {
			return true
		}
	}
	return false
}

func validTarget(g *models.Game, p *models.Player) bool {
	v := livingPlayer(g, p.VictimID)
	return v != nil && v.ID != p.ID && circleKey(g, v) != circleKey(g, p)
}

// assignFallbackTargets is used in team games when no team-safe circle exists.
// Every living hunter whose victim is gone, a teammate or themselves gets the
// living opponent with the fewest current hunters (ties: lowest player
// number). Hunters with a valid victim, and everybody's mission, are untouched,
// so several hunters may share a victim.
func assignFallbackTargets(g *models.Game) {
	hunters := map[string]int{}
	var needy []*models.Player
	for i := range g.Players {
		p := &g.Players[i]
		if !stillPlaying(p) {
			continue
		}
		if validTarget(g, p) {
			hunters[p.VictimID]++
		} else {
			needy = append(needy, p)
		}
	}
	for _, p := range needy {
		var best *models.Player
		for i := range g.Players {
			c := &g.Players[i]
			if !stillPlaying(c) || c.ID == p.ID || circleKey(g, c) == circleKey(g, p) {
				continue
			}
			if best == nil || hunters[c.ID] < hunters[best.ID] ||
				(hunters[c.ID] == hunters[best.ID] && c.Number < best.Number) {
				best = c
			}
		}
		if best == nil {
			p.VictimID = ""
			continue
		}
		p.VictimID = best.ID
		hunters[best.ID]++
	}
}
