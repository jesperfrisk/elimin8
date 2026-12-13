package models

import "time"

type Player struct {
	ID string `bson:"id"`
	// Name is the derived "First Last" display name; FirstName/LastName are
	// empty on documents stored before the split (see Names()).
	Name              string     `bson:"name"`
	FirstName         string     `bson:"firstName,omitempty"`
	LastName          string     `bson:"lastName,omitempty"`
	CodeHash          string     `bson:"codeHash"`
	CredentialVersion int        `bson:"credentialVersion"`
	JoinedAt          *time.Time `bson:"joinedAt,omitempty"`
	Included          bool       `bson:"included"`
	Mission           string     `bson:"mission,omitempty"`
	VictimID          string     `bson:"victimId,omitempty"`
	EliminatedAt      *time.Time `bson:"eliminatedAt,omitempty"`
	// Number is the stable public display number, fixed when the player is
	// added and never reused. Zero on games created before it existed.
	Number int `bson:"number,omitempty"`
	// Always persist the empty value so removing a photo clears MongoDB's field.
	PhotoID string `bson:"photoId"`

	// AssignmentChangedAt marks the last organizer reroll that changed this
	// player's target or mission. Only ever shown on the player's own view.
	AssignmentChangedAt *time.Time `bson:"assignmentChangedAt,omitempty"`

	// RemovedByOrganizer marks a player the organizer took out during the game
	// (WithdrawnAt = removed, EliminatedAt = eliminated, no kill credited).
	// Shown only on the player's own view and in the post-game results.
	RemovedByOrganizer bool `bson:"removedByOrganizer,omitempty"`

	// EliminatedBy is "roulette" for a Russian roulette death (#177), else
	// empty. Shown only on the player's own view and in the results.
	EliminatedBy string `bson:"eliminatedBy,omitempty"`

	// Reserved for Phase 1 features; not exposed in any view yet.
	TeamID         string     `bson:"teamId,omitempty"`
	WithdrawnAt    *time.Time `bson:"withdrawnAt,omitempty"`
	ConfirmedKills int        `bson:"confirmedKills,omitempty"`
}
