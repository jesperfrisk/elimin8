package models

// ResultWinner is a winning player or team: identity only.
type ResultWinner struct {
	Kind string `bson:"kind" json:"kind"` // "player" or "team"
	ID   string `bson:"id" json:"id"`
	Name string `bson:"name" json:"name"`
}

// ResultStanding is one player's (individual games) or team's (team games)
// final confirmed-kill count. Kill counts exist only here, after the game has
// ended; they never appear in any mid-game view.
type ResultStanding struct {
	Kind  string `bson:"kind" json:"kind"`
	ID    string `bson:"id" json:"id"`
	Name  string `bson:"name" json:"name"`
	Kills int    `bson:"kills" json:"kills"`
}

// Fate values for ResultMember.Fate.
const (
	FateSurvived   = "survived"
	FateEliminated = "eliminated"
	FateWithdrew   = "withdrew"
)

// ResultMember is one team member in the final results.
type ResultMember struct {
	ID           string        `json:"id"`
	Name         string        `json:"name"`
	PhotoURL     string        `json:"photoUrl,omitempty"`
	Kills        int           `json:"kills"`
	Fate         string        `json:"fate"`
	EliminatedBy *ResultPerson `json:"eliminatedBy,omitempty"`
	// ByOrganizer: the organizer removed or eliminated them (no killer, no kill).
	ByOrganizer bool `json:"byOrganizer,omitempty"`
	// Roulette: Russian roulette eliminated them (no killer, no kill).
	Roulette bool `json:"roulette,omitempty"`
}

// ResultPerson is a player's identity only.
type ResultPerson struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// ResultTeam is one team of an ended team game with its members. It is derived
// on read and only for ended games: membership, kills and fates never appear
// in any lobby or active view.
type ResultTeam struct {
	ID      string         `json:"id"`
	Name    string         `json:"name"`
	Kills   int            `json:"kills"`
	Winner  bool           `json:"winner"`
	Members []ResultMember `json:"members"`
}

// GameResult is the final, immutable result of a game, stored once when the
// game ends by survival or by timer expiry. Its JSON form is the response of
// GET /api/games/{id}/result.
type GameResult struct {
	Reason    string           `bson:"reason" json:"reason"` // "survival" or "timer"
	Tie       bool             `bson:"tie" json:"tie"`
	Winners   []ResultWinner   `bson:"winners" json:"winners"`
	Standings []ResultStanding `bson:"standings" json:"standings"`
	// Teams is derived when the result is served (never stored) and only for
	// ended team games.
	Teams []ResultTeam `bson:"-" json:"teams,omitempty"`
}
