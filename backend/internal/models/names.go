package models

import "strings"

// FullName is the derived display name "First Last". With no last name it is
// just the first name.
func FullName(first, last string) string {
	return strings.TrimSpace(strings.TrimSpace(first) + " " + strings.TrimSpace(last))
}

// SplitName splits a legacy single-string name on its first run of whitespace.
// A single word becomes the first name with an empty last name.
func SplitName(name string) (first, last string) {
	name = strings.TrimSpace(name)
	i := strings.IndexAny(name, " \t\n")
	if i < 0 {
		return name, ""
	}
	return name[:i], strings.TrimSpace(name[i:])
}

// Names returns the player's first and last name. Documents stored before the
// split existed carry only Name, which is split on read (no migration needed).
func (p Player) Names() (first, last string) {
	if p.FirstName != "" || p.LastName != "" {
		return p.FirstName, p.LastName
	}
	return SplitName(p.Name)
}
