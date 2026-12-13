package services

import (
	"errors"
	"fmt"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

// Russian roulette (#177): at a round end every living player without a
// confirmed elimination in that round takes one shot, one at a time, with an
// independent 1/6 chance of being eliminated. The show pauses the hunt; when it
// is over the round end's reshuffles happen and the next round starts.
//
// The timeline is fixed when the show starts, but each outcome is drawn only in
// the write that applies it (lazily in mutate and by the sweep), so no response
// can reveal a shot before it is due. Revision-checked saves apply every shot
// exactly once, also after a restart: overdue shots are then applied in order.

const (
	rouletteIntroSeconds   = 8
	rouletteSecondsPerShot = 4
	// rouletteGrace keeps a finished show on the board for a moment.
	rouletteGrace = 10 * time.Second
	rouletteOdds  = 6
)

// ErrHuntPaused: no reports or rerolls while the roulette show runs (409).
var ErrHuntPaused = errors.New("The hunt is paused during Russian roulette")

// showRunning reports whether a roulette show is in progress.
func showRunning(g *models.Game) bool {
	return g.Status == "active" && g.Roulette != nil && g.Roulette.FinishedAt == nil
}

// rouletteDue reports whether a shot is due, or a show must close because the
// game ended under it.
func rouletteDue(g *models.Game, now time.Time) bool {
	r := g.Roulette
	if r == nil || r.FinishedAt != nil {
		return false
	}
	return g.Status != "active" || r.NextDueAt == nil || !now.Before(*r.NextDueAt)
}

// shoot draws one shot: true is a hit.
func (s *GameService) shoot() bool {
	if s.Shoot != nil {
		return s.Shoot()
	}
	return cryptoIntn(rouletteOdds) == 0
}

// roundStartedAt is when the running round began. Rounds started before it was
// stored count from their deadline minus their length.
func roundStartedAt(g *models.Game, due time.Time) time.Time {
	r := g.Rounds
	if r.StartedAt != nil {
		return *r.StartedAt
	}
	if r.Minutes != nil {
		return due.Add(-roundLength(r))
	}
	return time.Time{}
}

// rouletteParticipants are the living players with no elimination confirmed in
// the round [from, to]. Pending, declined and earlier kills do not count, and
// neither does a teammate's kill.
func rouletteParticipants(g *models.Game, from, to time.Time) []string {
	exempt := map[string]bool{}
	for _, c := range g.Eliminations {
		if c.Status == "accepted" && c.ResolvedAt != nil && !c.ResolvedAt.Before(from) && !c.ResolvedAt.After(to) {
			exempt[c.KillerID] = true
		}
	}
	var ids []string
	for i := range g.Players {
		if p := &g.Players[i]; stillPlaying(p) && !exempt[p.ID] {
			ids = append(ids, p.ID)
		}
	}
	return ids
}

// rouletteSafe tells a living player, while a round with roulette runs,
// whether they already have a kill confirmed in it; nil otherwise.
func rouletteSafe(g *models.Game, p *models.Player) *bool {
	if !roundsRunning(g) || !g.Rounds.Roulette || !stillPlaying(p) {
		return nil
	}
	from := roundStartedAt(g, *g.Rounds.EndsAt)
	safe := false
	for _, c := range g.Eliminations {
		if c.KillerID == p.ID && c.Status == "accepted" && c.ResolvedAt != nil && !c.ResolvedAt.Before(from) {
			safe = true
		}
	}
	return &safe
}

// startRoulette starts the show for the round that ended at due, unless nobody
// takes part. The round clock stops until the show is over.
func startRoulette(g *models.Game, due time.Time) bool {
	ids := rouletteParticipants(g, roundStartedAt(g, due), due)
	if len(ids) == 0 {
		return false
	}
	shuffle(ids)
	r := &models.Roulette{ID: fmt.Sprintf("round-%d", g.Rounds.Number), StartsAt: due}
	for i, id := range ids {
		at := due.Add(time.Duration(rouletteIntroSeconds+(i+1)*rouletteSecondsPerShot) * time.Second)
		r.Shots = append(r.Shots, models.RouletteShot{PlayerID: id, DueAt: at})
	}
	r.NextDueAt = &r.Shots[0].DueAt
	g.Roulette = r
	g.Rounds.EndsAt = nil
	return true
}

// advanceRoulette applies every due shot in order. A hit eliminates the player
// without a kill, like an organizer elimination; once one player or team is
// left the game ends and the remaining shots are skipped. When the last shot is
// done the round end continues (see finishRound).
func (s *GameService) advanceRoulette(g *models.Game, now time.Time) bool {
	if !rouletteDue(g, now) {
		return false
	}
	r := g.Roulette
	last := r.StartsAt
	for i := range r.Shots {
		shot := &r.Shots[i]
		if shot.Outcome != "" {
			last = shot.DueAt
			continue
		}
		if g.Status != "active" {
			shot.Outcome = models.ShotSkipped
			continue
		}
		if shot.DueAt.After(now) {
			r.NextDueAt = &shot.DueAt
			return true
		}
		last = shot.DueAt
		p := livingPlayer(g, shot.PlayerID)
		switch {
		case p == nil:
			shot.Outcome = models.ShotSkipped
		case s.shoot():
			shot.Outcome = models.ShotBang
			p.EliminatedBy = models.EliminatedByRoulette
			exitWithoutKill(g, p, shot.DueAt, true)
		default:
			shot.Outcome = models.ShotClick
		}
	}
	if g.Status != "active" && last.After(now) {
		last = now
	}
	r.NextDueAt, r.FinishedAt = nil, &last
	if g.Status == "active" {
		s.finishRound(g, last, now)
	}
	return true
}

// boardRoulette is the show for the live board: while it runs and for a short
// grace after it. On a dark board no player is named.
func boardRoulette(g *models.Game, now time.Time) *models.RouletteView {
	r := g.Roulette
	if r == nil || (r.FinishedAt == nil && g.Status != "active") || (r.FinishedAt != nil && !now.Before(r.FinishedAt.Add(rouletteGrace))) {
		return nil
	}
	dark := BoardDark(g)
	v := &models.RouletteView{ID: r.ID, StartsAt: r.StartsAt, ServerNow: now, IntroSeconds: rouletteIntroSeconds, SecondsPerShot: rouletteSecondsPerShot, Total: len(r.Shots), Shots: []models.RouletteShotView{}}
	for i, shot := range r.Shots {
		sv := models.RouletteShotView{Index: i, DueAt: shot.DueAt, Outcome: shotOutcome(shot)}
		if p := playerByID(g, shot.PlayerID); p != nil && !dark {
			sv.Player = &models.RoulettePlayer{ID: p.ID, Name: p.Name, PhotoURL: PhotoURL(g.ID, p.PhotoID)}
		}
		v.Shots = append(v.Shots, sv)
	}
	return v
}

// myRoulette is the player's own shot in the show the board shows.
func myRoulette(g *models.Game, playerID string, now time.Time) *models.MyRouletteView {
	if boardRoulette(g, now) == nil {
		return nil
	}
	for _, shot := range g.Roulette.Shots {
		if shot.PlayerID == playerID {
			return &models.MyRouletteView{DueAt: shot.DueAt, Outcome: shotOutcome(shot)}
		}
	}
	return nil
}

func shotOutcome(shot models.RouletteShot) string {
	if shot.Outcome == "" {
		return models.ShotPending
	}
	return shot.Outcome
}

func playerByID(g *models.Game, id string) *models.Player {
	for i := range g.Players {
		if g.Players[i].ID == id {
			return &g.Players[i]
		}
	}
	return nil
}
