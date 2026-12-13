# Roadmap 🗺️

Planned and completed work for Elimin8. See the [README](README.md) for game
rules and the [CHANGELOG](CHANGELOG.md) for what has shipped.

## Phase 1: MVP

- [x] Create games
- [x] Join games using invitation codes
- [x] Configure teams manually or randomly
- [x] Configure missions
- [x] Randomly assign private missions, exhausting enabled entries before reuse
- [x] Assign private victims in one circle without self-targets
- [x] Generate team-safe victim assignments
- [x] Reveal private assignments when games start
- [x] Implement mutual elimination confirmation
- [x] Transfer victims and missions automatically
- [x] Support confirmed player withdrawals
- [x] Create privacy-safe Kill Board (replaced by the live board in the player menu's Board tab, #148)
- [x] Track kills privately
- [x] Support optional game timers
- [x] Detect individual and team winners
- [x] Calculate game results

### Phase 1 implementation and verification

All 16 MVP capabilities are implemented on `dev`. The evidence below maps each
checkbox to the merged implementation and regression coverage; completion does
not mean every deployment has been refreshed or every follow-up is resolved.

Joining fixture preparation (#94) moved the remaining ordinary browser setups to self-join and exercised manual entry. Retirement (#95) moves its historical excluded-player assertions into explicit repository-persisted controller fixtures; synthetic board/photo/recap tests remain unchanged.

| Capability | Implementation | Verification |
| --- | --- | --- |
| Create games | [Lifecycle service](backend/internal/services/lifecycle.go) | `TestLifecycleAndPrivacy` in [games tests](backend/internal/services/games_test.go) |
| Join with invitation codes | [Lifecycle service](backend/internal/services/lifecycle.go) | Lifecycle, private-code reset and concurrent join/start tests in [games tests](backend/internal/services/games_test.go) |
| Manual/random teams | [Team service](backend/internal/services/teams.go) | `TestTeamsManualRandomAndStartValidation` in [team tests](backend/internal/services/teams_test.go) |
| Configure missions | [Mission service](backend/internal/services/missions.go) | Persistence, privacy, validation and retry tests in [mission tests](backend/internal/services/missions_test.go) |
| Exhaust enabled missions before reuse | [Mission assignment](backend/internal/services/missions.go) | [Assignment tests](backend/internal/services/mission_assignment_test.go) |
| Single private victim circle | [Victim assignment](backend/internal/services/victims.go) | `TestVictimsFormOneCircleOfJoinedPlayers` in [victim tests](backend/internal/services/victims_test.go) |
| Team-safe assignment | [Victim assignment](backend/internal/services/victims.go) | [Team-circle tests](backend/internal/services/victims_team_test.go) and [transfer audit](backend/internal/services/team_victim_audit_test.go) |
| Reveal assignments at start | [Role-scoped views](backend/internal/services/views.go) | [Mission lifecycle](backend/internal/services/mission_lifecycle_test.go) and [victim lifecycle](backend/internal/services/victim_lifecycle_test.go) tests |
| Mutual elimination confirmation | [Elimination service](backend/internal/services/eliminations.go) | [Confirmation, decline, concurrency and privacy tests](backend/internal/services/eliminations_test.go) |
| Automatic victim/mission transfer | [Elimination service](backend/internal/services/eliminations.go) | Circle/transfer tests in [elimination tests](backend/internal/services/eliminations_test.go) and [team audit](backend/internal/services/team_victim_audit_test.go) |
| Confirmed withdrawals | [PR #28](https://github.com/jesperfrisk/elimin8/pull/28) | [Withdrawal tests](backend/internal/services/withdrawals_test.go), including transfers without a kill and concurrent confirmations |
| Privacy-safe Kill Board (removed in #148; the privacy-safe live board replaces it) | [PR #30](https://github.com/jesperfrisk/elimin8/pull/30) | Historical: `killboard_test.go` was deleted with the endpoint; the public board payload is covered by [board tests](backend/internal/services/board_test.go) |
| Private confirmed kills | [PR #24](https://github.com/jesperfrisk/elimin8/pull/24) | [Kill tests](backend/internal/services/kills_test.go), including `TestKillCountsNeverInAnyAPIResponse` |
| Optional timers | [Timer service](backend/internal/services/timer.go) | [Timer tests](backend/internal/services/timer_test.go) and [browser timer test](frontend/tests/timer.spec.js) |
| Individual/team winners | [PR #31](https://github.com/jesperfrisk/elimin8/pull/31), corrected by [PR #61](https://github.com/jesperfrisk/elimin8/pull/61) | [Winner tests](backend/internal/services/winners_test.go), including singleton-team elimination and withdrawal |
| Final results | [PR #33](https://github.com/jesperfrisk/elimin8/pull/33) | [Results tests](backend/internal/services/results_test.go), including ties, immutability and no mid-game kill counts |

The acceptance follow-ups are resolved: [#43](https://github.com/jesperfrisk/elimin8/issues/43)
fixed persisted timer/team clearing ([PR #60](https://github.com/jesperfrisk/elimin8/pull/60));
[#44](https://github.com/jesperfrisk/elimin8/issues/44) fixed singleton-team winner identity
([PR #61](https://github.com/jesperfrisk/elimin8/pull/61)); and
[#45](https://github.com/jesperfrisk/elimin8/issues/45) isolated browser-fixture login limits
([PR #64](https://github.com/jesperfrisk/elimin8/pull/64)). The
[#45 completion report](https://github.com/jesperfrisk/elimin8/issues/45#issuecomment-7215488952)
records two consecutive full Playwright runs passing 18/18 after the fixes.
That is recorded validation evidence, not a new test run by this documentation audit.

[#52](https://github.com/jesperfrisk/elimin8/issues/52) is also resolved by
[PR #66](https://github.com/jesperfrisk/elimin8/pull/66): normal runtime login
limits use validated client addresses behind configured trusted proxies, with
a bounded aggregate safeguard. This is separate from #45's test-only allowance;
the deployed proxy configuration still needs a live-stack check, as noted in
the [backend documentation](backend/README.md).

[#35](https://github.com/jesperfrisk/elimin8/issues/35) remains open to refresh
and identify the affected stale local runtime. It is not a missing Phase 1
feature. Phase 2/3 work below retains its existing scope.

## Phase 2: Improved Experience

- [x] Live game dashboard (public board API #36, board UI #39, elimination moment #40 and photos on tiles #41)
- [x] Advanced post-game statistics (recap API #38/#85, recap UI #42)

Joining fixture preparation (#93) moved seven core gameplay specs to self-join. Retirement (#95) moves the historical unjoined-player coverage into repository-persisted controller fixtures, preserving exclusion, assignment privacy and legacy code recovery without a production creation endpoint.

## Phase 3: Frictionless Joining and Richer Play

Joining and recovery:

- [x] One shared QR code per lobby (replaces per-player QR invitations): players scan it, enter their name, and press **Join** (backend #72; manual entry/shared route #91; organizer QR/link/code #92; organizer pre-add API/UI retired in #95 with legacy stored-player recovery and organizer code reset preserved)
- [x] Persistent cookie holding the player's unique ID, so they stay signed in as the same player (credential storage/issuance #82, session exchange/revocation #83, browser restoration, renewal and sign-out #84; parent #71)
- [x] Cookie-loss recovery: players can re-enter their unique code to reclaim their player and have the cookie set again (code login issues the remembered cookie in #82, session endpoints in #83, recovery form in #84; shared QR/manual self-join and pre-add retirement are delivered in #91/#92/#95)

Organizer invitation display (#92) delivers one shared lobby QR, public join link and readable/copyable code, using player entry #91. Retirement (#95) completes the joining slice by removing organizer pre-add and private invitations while keeping photo moderation and confirmed recovery-code reset.

Eliminations and missions:

- [x] Notify an eliminated player that they are out, who eliminated them, and how (the mission used); a persistent private in-app notice (`me.elimination`, #74), no push or OS notifications; the accept/decline step before elimination already exists
- [x] Mission presets (e.g. make someone laugh, high five, cheers, selfie) selectable when configuring a lobby (#75)
- [x] Dynamic targets and missions: only the *current* target can be eliminated, and a player's target and mission may change during play (verified in #107: existing inheritance and team-circle repair, with no additional reassignment mechanic)

Dynamic-assignment evidence (#107):

- Current-target enforcement: `TestEliminationOnlyAssignedTargetAndPreservesCircle` and `TestEliminationCannotAcceptLegacyNonTargetClaim` in [eliminations_test.go](backend/internal/services/eliminations_test.go). `TestRepairRejectsFormerLivingTargetWithoutMutation` in [eliminations_dynamic_test.go](backend/internal/services/eliminations_dynamic_test.go) also rejects a formerly valid, still-living target after elimination- or withdrawal-triggered repair, without changing state or sending an update.
- Target and mission inheritance: `TestEliminationDeclinePrivacyAndReconnect` in [eliminations_test.go](backend/internal/services/eliminations_test.go) and `TestWithdrawalTransfersAssignmentsWithoutAKill` in [withdrawals_test.go](backend/internal/services/withdrawals_test.go). The existing [elimination](frontend/tests/eliminations.spec.js) and [withdrawal](frontend/tests/withdrawal.spec.js) browser tests assert the new target and mission in player API responses and the live UI; elimination coverage also checks reload recovery.
- Obsolete claims: `TestEliminationConcurrentResponsesAndStaleClaims` in [eliminations_test.go](backend/internal/services/eliminations_test.go), `TestWithdrawalCancelsPendingEliminationClaims` in [withdrawals_test.go](backend/internal/services/withdrawals_test.go), and `TestRepairCancelsReportsWhoseTargetChanged` in [eliminations_repair_test.go](backend/internal/services/eliminations_repair_test.go) cover cancelled claims and rejected acceptance after a participant leaves or assignments change. `TestRepairCancellationSurvivesConcurrentResponseRetry` in the repair tests covers optimistic-write retries.
- Team-safe reassignment: `TestAuditTeammateVictims` in [team_victim_audit_test.go](backend/internal/services/team_victim_audit_test.go) checks starts and elimination/withdrawal transfers across team-size partitions, preserving one safe circle and matching player target projections.

Media:

- [x] Upload a photo/selfie per game and per temporary player account (backend #54, UI #41)
- [x] Object storage (RustFS or another S3-compatible store) in the Docker Compose infrastructure
- [x] Delete all uploaded images 24 hours after the game ends (configurable retention, `PHOTO_RETENTION_HOURS`; #37 / #55)

Development seeder CLI (#96): ready individual and team examples, real API-only self-joining, private resumable checkpoints and confirmed-reset recovery are delivered. This is partial developer-experience delivery; automatic Docker-based `make dev` invocation is the separate #97 slice.

Developer experience:

- [x] `make dev`: seed realistic individual/team lobbies with joined players and missions (#96 CLI; #97 explicit Docker seeding after healthy Compose startup, reusable credential manifest, configured ports/project and matching reset override; #105 stack/URLs)
- [x] Backend build revision at `GET /api/version` to spot stale Docker images (#98; diagnostic only, rebuild is still manual via `make up`)
- [x] `make reset`: restore everything to a clean state (#76: removes this Compose project's MongoDB and RustFS volumes without reseeding)

Playtest fixes (#118):

- [x] App icon: SVG favicon, apple-touch-icon and web manifest (#119). Other #118 items are tracked separately.
- [x] Download and share the lobby QR code as a PNG (#120).
- [x] Team games no longer end early on a majority: fallback targeting (shared victims, least-hunted opponent) until one team remains (#121).
- [x] Players must give a first name and surname (#122): `POST /api/join` takes `firstName`/`lastName`; `name` stays the derived "First Last" and legacy stored names are split on read. The join form shows two fields; the one-screen join redesign is a separate ticket.
- [x] One-screen join (#124): names, optional photo, recovery code and **Continue to game** on a single screen; the lobby nag for players without a photo was removed again in #146.
- [x] Teams and their members on the final results (#123): `GET /api/games/{id}/result` and the recap gain `teams` (winners first; per member photo, kills, survived / eliminated by / withdrew) for ended team games only; team cards on the results screen (player and organizer) and the TV recap.
- [x] Player hunt view (#125): "The game is on" header with timer, hero victim card (photo or placeholder, name, team name in team games; `me.victim` gains `photoUrl`/`teamName`, own victim only), mission, then report an elimination; stats and the TV link are hidden from active players.
- [x] Start game modal (#126): organizer chooses Individual or Teams (randomize with reshuffle, or assign manually) in one modal; the photo gate (409 with `missingPhotos`) was reversed in #146. Removing a player from the modal is not possible yet (no remove-player endpoint).
- [x] Sticky "Were you eliminated?" banner (#128): pinned to the top of every game screen with Accept and Decline in it, live over MQTT, on load, `aria-live`, vibration where supported; replaces the inline prompt.
- [x] Hamburger menu for the active game (#127): Hunt (default), Team (team games only), Board and Me sections for players; lobby, finished and organizer screens unchanged.
- [x] Stale Playwright specs fixed (#139): withdrawal, games, teams and team-victim-audit updated for the redesign (static check only; run `make frontend-test` to confirm).

Playtest fixes round 2 (#142):

- [x] Return page (#144): `#/return` holds the private-code form and the saved-games list (with an empty state); the home page shows a "Return to a game →" link instead of the list, and the join pages link to it.
- [x] Two-step join (#143): `#/player` is the lobby code and Continue, `#/join/<CODE>` (also the QR target) is the name and photo page, backed by a rate-limited `GET /api/join/{code}` lookup returning only `{name, joinable}`; "already in as <name>" for a browser that joined; the private-code panel and saved games move off the join pages (the `#/return` page is #144).
- [x] Mission on the death-confirmation banner (#147): the killer's mission is snapshotted onto the claim when reported and shown to the victim in the sticky banner (victim, killer and organizer only, pending claims only; never other players, board, recap, killboard or public); the receipt after accept shows the same mission; legacy pending claims fall back to the killer's current mission. Other #142 items are tracked separately.
- [x] Photos fully optional (#146): no start gate or lobby nag, `PlayerAvatar` initials on every surface that shows a player (board, hunt card, team panel, start modal, recap). Reverses #126's gate and #124's nag. Playwright specs updated statically; run `make frontend-test` to confirm.
- [x] Organizer reroll (#151): per-player and reroll-all of target and mission (organizer only, active game), 409 while an affected hunter has a pending claim, and a dismissible Hunt notice for affected players only. In a team game a single reroll is refused when the player's next target would be a teammate (superseded by #159: it now falls back to swapping the victim with a teammate, so it works in 2-team games with 6+ players; a 4-player 2-team game is still refused). Playwright spec added statically; run `make frontend-test` to confirm.
- [x] Board tab shows the live board and the Kill Board is removed (#148): the menu's Board tab renders the TV board (`Board.jsx` with `embedded`: photo/initials tiles, numbers, status, timer, elimination moments, sound, fullscreen, recap) from the public board API and MQTT; `KillBoard.jsx` and `GET /api/games/{id}/killboard` are deleted (the Phase 1 "Kill Board" item above was replaced by the live board). The organizer's in-game screen no longer has a Kill Board panel.
- [x] Team panel as live-board tiles, only after start (#149): `me.team` exists only once the game has started and lists only joined players, each with `photoUrl` and `status` (`TeamMemberView`); the Team tab renders the board's shared tile (photo/initials, name, status, dimmed when eliminated or withdrawn) with the player marked "You" (default, unconfirmed); fixes the lobby team leak. Playwright spec `team-panel.spec.js` added and passing against an isolated Docker stack.
- [x] Invitation code hidden from players (#150): UI only. The game page stat, saved-game entries, the sign-in-again form and the recovery-code copy text no longer show the code to players in any state (lobby, active, eliminated, withdrawn, ended); the organizer still sees code, QR and copy. The API still returns `invitationCode` to players by product-owner decision (needed for private-code login and saved games). Playwright `invitation-code-hidden.spec.js` added and passing against an isolated Docker stack.
- [x] Recovery code as a lobby modal (#145): Join game goes straight into the lobby; the one-time recovery code opens in a modal there (Copy, I've saved it; not dismissible by backdrop/Esc), kept in `sessionStorage` per game until acknowledged so a reload shows it again, never in `localStorage`. The inline recovery panel remains for `registration_incomplete` only. Playwright specs updated and run against an isolated Docker stack.
- [x] Remove a player from the lobby (#166): organizer-only `DELETE /api/games/{id}/players/{player}` (lobby only; 409 once started) removes the player from the roster, team, pending requests and count, deletes their photo best effort and kills their tokens and remembered sign-in; their open tab shows a "You were removed" state and they can rejoin with the lobby code. Roster **Remove** button with confirmation. Playwright `remove-player.spec.js` added and run against an isolated Docker stack. The in-game remove/eliminate is the follow-up #167.
- [x] Organizer removes or eliminates a player during the game (#167): `DELETE .../players/{player}` now also works in an active game (status `withdrawn`) and `POST .../players/{player}/eliminate` sets `eliminated`; neither credits a kill, the hunter inherits victim and mission like after a confirmed withdrawal, winner and circle/fallback repair run, pending claims and withdrawal requests are dropped. The affected player sees an organizer notice, the hunter the reroll notice, results and recap say "Eliminated by the organizer" / "Left the game". Roster **Remove** and **Eliminate** buttons with confirmation. Playwright `remove-eliminate-ingame.spec.js` added and run against an isolated Docker stack.

Endgame and game modes (#171):

- [x] Dark live board: goes dark at X players alive or by the organizer's button, showing only alive/out numbers or nothing but an animation and the clock; hidden in the API too (backend #172, UI #173).
- [x] Random target mode: several hunters may share a target, and a hunter whose target dies gets a new random one (#174).
- [x] Rounds: a repeating clock that automatically reshuffles targets and/or missions (backend #175: `PUT /api/games/{id}/rounds`, `round` in game and board views; settings and countdowns UI #176: start-modal options, organizer panel, "Round N" countdown on Hunt, the lit board and both dark boards).
- [ ] Russian roulette at round end: players without a confirmed elimination in the round each have a 1/6 chance of dying, one at a time (backend #177 shipped, settings and phones #178 shipped, 3D revolver #179 (scene shipped, standalone and not wired in yet), live board show #180).
- [ ] Several targets per player at the same time, as another game mode (no ticket yet; decide after playtesting random mode and rounds).
