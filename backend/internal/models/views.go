package models

import "time"

// ParticipantView is safe to share with other players: no private assignments.
type ParticipantView struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	FirstName string `json:"firstName"`
	LastName  string `json:"lastName"`
	// active | eliminated | withdrawn. Absent, like EliminatedAt, in players'
	// views while the live board is dark.
	Status       string     `json:"status,omitempty"`
	EliminatedAt *time.Time `json:"eliminatedAt,omitempty"`
}

type PlayerView struct {
	ID           string      `json:"id"`
	Name         string      `json:"name"`
	FirstName    string      `json:"firstName"`
	LastName     string      `json:"lastName"`
	JoinedAt     *time.Time  `json:"joinedAt"`
	Included     bool        `json:"included"`
	Status       string      `json:"status,omitempty"` // set for participants once the game has started
	Mission      string      `json:"mission,omitempty"`
	Victim       *VictimView `json:"victim,omitempty"`
	EliminatedAt *time.Time  `json:"eliminatedAt,omitempty"`
	PhotoURL     string      `json:"photoUrl,omitempty"`

	// Only ever set on the player's own "me" view.
	Team *TeamView `json:"team,omitempty"`
	// Only ever set on the player's own "me" view: when the organizer last
	// rerolled this player's target or mission. It never says why or who else.
	AssignmentChangedAt *time.Time `json:"assignmentChangedAt,omitempty"`
	// Only ever set on the player's own "me" view: the organizer took them out
	// of the running game (status says removed vs eliminated). Never on the
	// organizer's player list or any other player's view.
	RemovedByOrganizer bool `json:"removedByOrganizer,omitempty"`
	// Only ever set on the player's own "me" view: "roulette" when Russian
	// roulette eliminated them.
	EliminatedBy string `json:"eliminatedBy,omitempty"`
	// Only ever set on the player's own "me" view: their shot in the roulette show.
	Roulette *MyRouletteView `json:"roulette,omitempty"`
	// Only ever set on the player's own "me" view, while a round with Russian
	// roulette runs and they are alive: whether a kill confirmed this round
	// already keeps them out of the roulette (#178).
	RouletteSafe *bool `json:"rouletteSafe,omitempty"`
	// Only ever set on the victim's own "me" view after a confirmed elimination.
	Elimination *EliminationReceipt `json:"elimination,omitempty"`
}

// WinnerView is the public survival winner: a player or a team, by name only.
type WinnerView struct {
	Kind string `json:"kind"` // "player" or "team"
	ID   string `json:"id"`
	Name string `json:"name"`
}

// VictimView exposes identity only, never the victim's private assignments.
type VictimView struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	FirstName string `json:"firstName"`
	LastName  string `json:"lastName"`
	// Only ever set on the requesting player's own me.victim.
	PhotoURL string `json:"photoUrl,omitempty"`
	TeamName string `json:"teamName,omitempty"` // team games only
}

type GameView struct {
	ID               string            `json:"id"`
	Name             string            `json:"name"`
	Description      string            `json:"description"`
	InvitationCode   string            `json:"invitationCode"`
	Status           string            `json:"status"`
	Revision         int64             `json:"revision"`
	CreatedAt        time.Time         `json:"createdAt"`
	StartedAt        *time.Time        `json:"startedAt"`
	EndedAt          *time.Time        `json:"endedAt"`
	JoinedCount      int               `json:"joinedCount"`
	InvitedCount     int               `json:"invitedCount"`
	ParticipantCount int               `json:"participantCount"`
	Players          []PlayerView      `json:"players,omitempty"`
	Me               *PlayerView       `json:"me,omitempty"`
	Missions         *[]LobbyMission   `json:"missions,omitempty"`
	Participants     []ParticipantView `json:"participants,omitempty"`
	Eliminations     []EliminationView `json:"eliminations,omitempty"`
	WinnerID         string            `json:"winnerId,omitempty"` // player winners only
	Winner           *WinnerView       `json:"winner"`             // null until the game has ended

	// Timer: visible to every role. Remaining time is computed at view time.
	TimerMinutes     *int       `json:"timerMinutes"`
	EndsAt           *time.Time `json:"endsAt"`
	RemainingSeconds *int64     `json:"remainingSeconds"`
	EndReason        *string    `json:"endReason"`

	// BoardDark is sent to players only: the live board is dark and the
	// participants carry no status.
	BoardDark *bool `json:"boardDark,omitempty"`

	// Round is the running round, null when there is none. Every role sees it.
	Round *RoundView `json:"round"`
	// HuntPaused: a Russian roulette show is running, reports wait. Every role.
	HuntPaused bool `json:"huntPaused,omitempty"`

	// Organizer only.
	Blackout *BlackoutView `json:"blackout,omitempty"`
	Rounds   *RoundsView   `json:"rounds,omitempty"`

	// Organizer only. Players and participants never receive team setup.
	Mode       string          `json:"mode,omitempty"`
	TargetMode TargetMode      `json:"targetMode,omitempty"`
	Teams      []TeamSetupView `json:"teams,omitempty"`
}

type Admission struct {
	Token          string    `json:"token"`
	ExpiresAt      time.Time `json:"expiresAt"`
	Role           string    `json:"role"`
	ClientPrefix   string    `json:"clientPrefix"`
	Topic          string    `json:"topic"`
	Game           GameView  `json:"game"`
	ManagementCode string    `json:"managementCode,omitempty"`
}

type IssuedPlayer struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
}
