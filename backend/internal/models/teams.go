package models

// GameMode selects individual or team play. The zero value means individual.
type GameMode string

const (
	ModeIndividual GameMode = "individual"
	ModeTeam       GameMode = "team"
)

// TargetMode selects how targets are dealt. The zero value means the circle.
type TargetMode string

const (
	TargetsCircle TargetMode = "circle"
	TargetsRandom TargetMode = "random" // several hunters may share a target
)

// Team groups players. Membership lives on Player.TeamID (one source of truth).
type Team struct {
	ID   string `bson:"id"`
	Name string `bson:"name"`
}

// TeamSetupView is the organizer's view of a team. Never sent to players.
type TeamSetupView struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	PlayerIDs []string `json:"playerIds"`
}

// TeamView is a player's own team: their name and teammates, nothing else.
// It is only present once the game has started.
type TeamView struct {
	Name    string           `json:"name"`
	Members []TeamMemberView `json:"members"`
}

// TeamMemberView is a joined teammate as the live board shows them: identity,
// photo and status (active, eliminated or withdrawn). Never missions, targets
// or kill counts.
type TeamMemberView struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Status   string `json:"status"`
	PhotoURL string `json:"photoUrl,omitempty"`
}
