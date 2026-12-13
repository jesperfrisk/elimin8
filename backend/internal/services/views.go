package services

import (
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
)

func View(g *models.Game, a models.Access) models.GameView {
	v := models.GameView{ID: g.ID, Name: g.Name, Description: g.Description, InvitationCode: g.InvitationCode, Status: g.Status, Revision: g.Revision, CreatedAt: g.CreatedAt, StartedAt: g.StartedAt, EndedAt: g.EndedAt, InvitedCount: len(g.Players)}
	if a.PlayerID == "" {
		missions := append([]models.LobbyMission{}, g.Missions...)
		v.Missions = &missions
	}
	if g.WinnerKind != winnerTeam {
		v.WinnerID = g.WinnerID
	}
	v.Winner = winnerView(g)
	timerView(&v, g)
	now := time.Now()
	v.Round = roundView(g, now)
	v.HuntPaused = showRunning(g)
	dark := BoardDark(g)
	if a.PlayerID != "" {
		v.BoardDark = &dark
	}
	if a.PlayerID == "" {
		v.Blackout = blackoutView(g)
		v.Rounds = roundsView(g)
		v.Mode = string(models.ModeIndividual)
		if g.Mode != "" {
			v.Mode = string(g.Mode)
		}
		v.TargetMode = models.TargetsCircle
		if g.TargetMode != "" {
			v.TargetMode = g.TargetMode
		}
		if g.Mode == models.ModeTeam {
			v.Teams = setupViews(g)
		}
	}
	for _, claim := range g.Eliminations {
		if a.PlayerID == "" || claim.KillerID == a.PlayerID || claim.VictimID == a.PlayerID {
			v.Eliminations = append(v.Eliminations, eliminationView(g, claim))
		}
	}
	identities := make(map[string]models.VictimView, len(g.Players))
	for _, p := range g.Players {
		if p.Included {
			first, last := p.Names()
			identities[p.ID] = models.VictimView{ID: p.ID, Name: p.Name, FirstName: first, LastName: last}
		}
	}
	for _, p := range g.Players {
		if p.JoinedAt != nil {
			v.JoinedCount++
		}
		if p.Included {
			v.ParticipantCount++
		}
		first, last := p.Names()
		pv := models.PlayerView{ID: p.ID, Name: p.Name, FirstName: first, LastName: last, JoinedAt: p.JoinedAt, Included: p.Included, EliminatedAt: p.EliminatedAt}
		pv.PhotoURL = PhotoURL(g.ID, p.PhotoID)
		if g.Status != "lobby" && p.Included {
			pv.Status = PlayerStatus(p)
			shared := models.ParticipantView{ID: p.ID, Name: p.Name, FirstName: first, LastName: last, Status: pv.Status, EliminatedAt: p.EliminatedAt}
			if dark && a.PlayerID != "" {
				// Dark board: names only (to name claims), never who is alive.
				shared.Status, shared.EliminatedAt = "", nil
			}
			v.Participants = append(v.Participants, shared)
		}
		if g.Status != "lobby" && stillPlaying(&p) {
			pv.Mission = p.Mission
			if victim, ok := identities[p.VictimID]; ok {
				pv.Victim = &victim
			}
		}
		if a.PlayerID == "" {
			v.Players = append(v.Players, pv)
		}
		if a.PlayerID == p.ID {
			v.Me = &pv
		}
	}
	if v.Me != nil {
		v.Me.Victim = huntVictim(g, v.Me.Victim)
		v.Me.Team = teamViewFor(g, a.PlayerID)
		v.Me.Elimination = receiptFor(g, a.PlayerID)
		for i := range g.Players {
			if g.Players[i].ID == a.PlayerID {
				v.Me.AssignmentChangedAt = g.Players[i].AssignmentChangedAt
				v.Me.RemovedByOrganizer = g.Players[i].RemovedByOrganizer
				v.Me.EliminatedBy = g.Players[i].EliminatedBy
				v.Me.Roulette = myRoulette(g, a.PlayerID, now)
				v.Me.RouletteSafe = rouletteSafe(g, &g.Players[i])
			}
		}
	}
	return v
}

// eliminationView converts a claim for a viewer already allowed to see it
// (organizer, killer or victim). The reported mission rides only on a pending
// claim: legacy claims without a snapshot fall back to the killer's current one.
func eliminationView(g *models.Game, c models.Elimination) models.EliminationView {
	v := models.EliminationView{ID: c.ID, KillerID: c.KillerID, VictimID: c.VictimID, Status: c.Status, CreatedAt: c.CreatedAt, ResolvedAt: c.ResolvedAt}
	if c.Status == "pending" {
		v.Mission = c.Mission
		if v.Mission == "" {
			if killer := livingPlayer(g, c.KillerID); killer != nil {
				v.Mission = killer.Mission
			}
		}
	}
	return v
}

// receiptFor builds the victim's private notice from their own accepted
// elimination. Pending, declined and cancelled claims never produce one.
func receiptFor(g *models.Game, victimID string) *models.EliminationReceipt {
	for _, c := range g.Eliminations {
		if c.VictimID != victimID || c.Status != "accepted" || c.ResolvedAt == nil {
			continue
		}
		r := &models.EliminationReceipt{Killer: models.VictimView{ID: c.KillerID, Name: "A player"}, ConfirmedAt: *c.ResolvedAt}
		for _, p := range g.Players {
			if p.ID == c.KillerID {
				r.Killer.Name = p.Name
			}
		}
		if c.Mission != "" {
			m := c.Mission
			r.Mission = &m
		}
		return r
	}
	return nil
}

// huntVictim enriches the caller's own victim with the photo and (team games)
// the team name. It runs only for the requesting player's "me" view, so no
// other player's victim ever carries a photo or team.
func huntVictim(g *models.Game, victim *models.VictimView) *models.VictimView {
	if victim == nil {
		return nil
	}
	out := *victim
	for _, p := range g.Players {
		if p.ID != victim.ID {
			continue
		}
		out.PhotoURL = PhotoURL(g.ID, p.PhotoID)
		if g.Mode == models.ModeTeam {
			for _, t := range g.Teams {
				if t.ID != "" && t.ID == p.TeamID {
					out.TeamName = t.Name
				}
			}
		}
	}
	return &out
}
