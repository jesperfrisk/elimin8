package models

import "time"

// BoardView is the unauthenticated live-board payload. It is deliberately
// minimal: names, ids, a stable display number, status, the active count and
// the timer. It must never carry missions, targets, hunters, teams, kill
// counts, killer identities or codes. While the board is dark (Dark is set)
// Players is empty, and style "black" carries no counts either.
type BoardView struct {
	GameID string `json:"gameId"`
	Name   string `json:"name"`
	Status string `json:"status"`
	// Dark is null on a lit board, otherwise the style of the dark one.
	Dark *BlackoutStyle `json:"dark"`
	// ActiveCount is absent only on a "black" board; OutCount (eliminated and
	// withdrawn) is present only on a "counts" board.
	ActiveCount *int        `json:"activeCount,omitempty"`
	OutCount    *int        `json:"outCount,omitempty"`
	Timer       *BoardTimer `json:"timer"`
	// Round is the running round, null when there is none. Only its number and
	// deadline are public: never what the end of the round will do.
	Round *RoundView `json:"round"`
	// Roulette is the Russian roulette show, null when none is on. While the
	// board is dark no shot names a player.
	Roulette *RouletteView `json:"roulette"`
	Players  []BoardPlayer `json:"players"`
}

type BoardPlayer struct {
	ID     string `json:"id"`
	Number int    `json:"number"`
	Name   string `json:"name"`
	Status string `json:"status"`
	// PhotoURL is the opaque, relative URL of the player's photo (absent when they
	// have none). Photos of included participants are readable by board viewers.
	PhotoURL string `json:"photoUrl,omitempty"`
}

type BoardTimer struct {
	Minutes          int        `json:"minutes"`
	EndsAt           *time.Time `json:"endsAt"`
	RemainingSeconds *int64     `json:"remainingSeconds"`
	EndReason        *string    `json:"endReason"`
}

// Player statuses on the public board and in the shared participant list.
const (
	BoardActive     = "active"
	BoardEliminated = "eliminated"
	BoardWithdrawn  = "withdrawn"
)
