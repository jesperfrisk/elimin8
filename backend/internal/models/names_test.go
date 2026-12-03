package models

import "testing"

func TestNameDerivation(t *testing.T) {
	if got := FullName(" Ada ", " Lovelace "); got != "Ada Lovelace" {
		t.Fatalf("FullName = %q", got)
	}
	cases := []struct{ in, first, last string }{
		{"Alex Morgan", "Alex", "Morgan"},
		{"  Mary  Jane Watson ", "Mary", "Jane Watson"},
		{"Cher", "Cher", ""},
		{"", "", ""},
	}
	for _, c := range cases {
		if f, l := SplitName(c.in); f != c.first || l != c.last {
			t.Errorf("SplitName(%q) = %q,%q", c.in, f, l)
		}
		if f, l := (Player{Name: c.in}).Names(); f != c.first || l != c.last {
			t.Errorf("legacy Names(%q) = %q,%q", c.in, f, l)
		}
	}
	if f, l := (Player{Name: "Ada Lovelace", FirstName: "Ada", LastName: "King Lovelace"}).Names(); f != "Ada" || l != "King Lovelace" {
		t.Errorf("stored names ignored: %q,%q", f, l)
	}
}
