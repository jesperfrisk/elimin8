package models

import "time"

// Shot outcomes. A stored shot has no outcome until it is due: it is drawn in
// the same write that applies it, so no response can know it in advance.
const (
	ShotPending = "pending"
	ShotClick   = "click"
	ShotBang    = "bang"
	ShotSkipped = "skipped" // the player left the game, or the game ended first
)

// EliminatedByRoulette is Player.EliminatedBy for a Russian roulette death.
const EliminatedByRoulette = "roulette"

// Roulette is one Russian roulette show at a round end (#177). The game keeps
// the last one, so the board can still show it for a moment after it is over.
type Roulette struct {
	ID       string    `bson:"id"`
	StartsAt time.Time `bson:"startsAt"`
	// Shots are in firing order with fixed due times.
	Shots []RouletteShot `bson:"shots"`
	// NextDueAt is the due time of the next unresolved shot, for the sweep. Nil
	// once the show is over.
	NextDueAt  *time.Time `bson:"nextDueAt,omitempty"`
	FinishedAt *time.Time `bson:"finishedAt,omitempty"`
}

type RouletteShot struct {
	PlayerID string    `bson:"playerId"`
	DueAt    time.Time `bson:"dueAt"`
	Outcome  string    `bson:"outcome,omitempty"` // empty until resolved
}

// RouletteView is the show on the public live board.
type RouletteView struct {
	ID             string             `json:"id"`
	StartsAt       time.Time          `json:"startsAt"`
	ServerNow      time.Time          `json:"serverNow"`
	IntroSeconds   int                `json:"introSeconds"`
	SecondsPerShot int                `json:"secondsPerShot"`
	Total          int                `json:"total"`
	Shots          []RouletteShotView `json:"shots"`
}

type RouletteShotView struct {
	Index   int       `json:"index"`
	DueAt   time.Time `json:"dueAt"`
	Outcome string    `json:"outcome"`
	// Player is null while the board is dark.
	Player *RoulettePlayer `json:"player"`
}

type RoulettePlayer struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	PhotoURL string `json:"photoUrl,omitempty"`
}

// MyRouletteView is a participant's own shot, on their own "me" view only.
type MyRouletteView struct {
	DueAt   time.Time `json:"dueAt"`
	Outcome string    `json:"outcome"`
}
