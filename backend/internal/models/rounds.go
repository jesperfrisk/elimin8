package models

import "time"

// Rounds is the optional repeating round clock: one shared countdown that, when
// it reaches zero, applies the chosen end-of-round effects by itself and starts
// the next round. The settings and the running state live together; the clock
// runs only while the game is active and Minutes is set.
type Rounds struct {
	// Minutes is the length of a round; nil turns rounds off. A new length
	// applies from the next round, never to the one that is running.
	Minutes *int `bson:"minutes,omitempty"`
	// The end-of-round effects. They are read when a round ends.
	ReshuffleTargets  bool `bson:"reshuffleTargets,omitempty"`
	ReshuffleMissions bool `bson:"reshuffleMissions,omitempty"`
	// Roulette runs Russian roulette at each round end (#177).
	Roulette bool `bson:"roulette,omitempty"`
	// Number is the round that is running, or the last one that ran. It only
	// ever grows, also across a stop and a restart of the clock.
	Number int `bson:"number,omitempty"`
	// EndsAt is nil while a roulette show runs: the next round starts after it.
	EndsAt *time.Time `bson:"endsAt,omitempty"`
	// StartedAt is when the running round began; kills since then exempt a
	// player from the roulette.
	StartedAt *time.Time `bson:"startedAt,omitempty"`
}

// RoundsView is the organizer's view of the settings. Never sent to players.
type RoundsView struct {
	Minutes           *int `json:"minutes"`
	ReshuffleTargets  bool `json:"reshuffleTargets"`
	ReshuffleMissions bool `json:"reshuffleMissions"`
	Roulette          bool `json:"roulette"`
}

// RoundView is the running round, visible to every role and on the live
// board. It carries nothing about what happens when the round ends.
type RoundView struct {
	Number           int       `json:"number"`
	EndsAt           time.Time `json:"endsAt"`
	RemainingSeconds int64     `json:"remainingSeconds"`
}
