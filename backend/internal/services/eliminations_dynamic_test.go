package services_test

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/jesperfrisk/elimin8/backend/internal/services"
)

func TestRepairRejectsFormerLivingTargetWithoutMutation(t *testing.T) {
	ctx := context.Background()
	for _, transfer := range []string{"elimination", "withdrawal"} {
		t.Run(transfer, func(t *testing.T) {
			s, repo, access := staleReportGame(t)
			oldClaim, err := s.ReportElimination(ctx, access[3], "4")
			if err != nil {
				t.Fatal(err)
			}
			if transfer == "elimination" {
				claim, err := s.ReportElimination(ctx, access[0], "1")
				if err != nil {
					t.Fatal(err)
				}
				if err := s.RespondElimination(ctx, access[1], claim.ID, true); err != nil {
					t.Fatal(err)
				}
			} else {
				withdraw(t, s, access[1])
			}

			before, err := repo.Get(ctx, access[0].GameID)
			if err != nil {
				t.Fatal(err)
			}
			// Unlike a removed target, both players here are still alive. Only
			// their changed assignment can make this formerly valid report fail.
			for _, index := range []int{3, 4} {
				p := before.Players[index]
				if !p.Included || p.EliminatedAt != nil || p.WithdrawnAt != nil {
					t.Fatalf("fixture player %d is no longer active", index)
				}
			}
			currentTarget := before.Players[3].VictimID
			if currentTarget == "4" || currentTarget == "" || claimStatus(before, oldClaim.ID) != "cancelled" {
				t.Fatal("fixture did not repair the hunter's assignment and cancel its old report")
			}
			hunter := services.View(before, access[0]).Me
			if hunter == nil || hunter.Mission != "Mission 1" || hunter.Victim == nil || hunter.Victim.ID != before.Players[0].VictimID {
				t.Fatal("player projection did not expose the inherited mission and current repaired target")
			}

			// A fresh service must use the persisted assignment rather than the
			// hunter's previous target. A rejection must not write or notify.
			s = services.NewGameService(repo)
			notifications := 0
			s.Notify = func() { notifications++ }
			if _, err := s.ReportElimination(ctx, access[3], "4"); !errors.Is(err, services.ErrElimination) {
				t.Fatalf("former living target accepted after %s: %v", transfer, err)
			}
			after, err := repo.Get(ctx, access[0].GameID)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(before, after) || notifications != 0 {
				t.Fatal("rejected obsolete-target report changed persisted state or sent an update")
			}
			if _, err := s.ReportElimination(ctx, access[3], currentTarget); err != nil {
				t.Fatalf("current replacement target is not reportable: %v", err)
			}
		})
	}
}
