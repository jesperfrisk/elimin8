package models

import "time"

type Elimination struct {
	ID         string     `bson:"id" json:"id"`
	KillerID   string     `bson:"killerId" json:"killerId"`
	VictimID   string     `bson:"victimId" json:"victimId"`
	Status     string     `bson:"status" json:"status"`
	CreatedAt  time.Time  `bson:"createdAt" json:"createdAt"`
	ResolvedAt *time.Time `bson:"resolvedAt,omitempty" json:"resolvedAt,omitempty"`

	// Mission is the killer's mission, snapshotted when the claim is reported
	// and kept when the victim accepts (before the assignment transfers). It is
	// private: never serialized from the model (json:"-"). Only EliminationView
	// (pending claim: victim, killer, organizer) and EliminationReceipt (victim,
	// after accept) expose it. Claims stored before #147 have none until accept.
	Mission string `bson:"mission,omitempty" json:"-"`
}

// EliminationView is the claim as sent in GameView.Eliminations. It repeats the
// public claim fields and adds the reported mission, set only on a pending claim
// and only for the victim, the killer and the organizer.
type EliminationView struct {
	ID         string     `json:"id"`
	KillerID   string     `json:"killerId"`
	VictimID   string     `json:"victimId"`
	Status     string     `json:"status"`
	CreatedAt  time.Time  `json:"createdAt"`
	ResolvedAt *time.Time `json:"resolvedAt,omitempty"`
	Mission    string     `json:"mission,omitempty"`
}

// EliminationReceipt is the victim's own notice of a confirmed elimination.
// Mission is null for eliminations stored before snapshots existed.
type EliminationReceipt struct {
	Killer      VictimView `json:"killer"`
	Mission     *string    `json:"mission"`
	ConfirmedAt time.Time  `json:"confirmedAt"`
}
