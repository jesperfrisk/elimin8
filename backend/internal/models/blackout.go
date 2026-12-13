package models

// BlackoutStyle is what a dark live board still shows.
type BlackoutStyle string

const (
	BlackoutCounts BlackoutStyle = "counts" // how many are alive and out
	BlackoutBlack  BlackoutStyle = "black"  // nothing but the clock
)

// Blackout is the organizer's dark live board setting. Whether the board is
// dark right now is derived from it (services.BoardDark), not stored.
type Blackout struct {
	// AliveThreshold darkens the board at this many living players; nil is off.
	AliveThreshold *int          `bson:"aliveThreshold,omitempty"`
	Style          BlackoutStyle `bson:"style,omitempty"`
	// Override is the organizer's manual choice (dark or lit); nil follows the
	// threshold.
	Override *bool `bson:"override,omitempty"`
}

// BlackoutView is the organizer's view of the setting. Never sent to players.
type BlackoutView struct {
	AliveThreshold *int          `json:"aliveThreshold"`
	Style          BlackoutStyle `json:"style"`
	Dark           bool          `json:"dark"`
}
