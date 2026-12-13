# Changelog

Notable changes and the reasoning behind them. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- Russian roulette show on the live board (#180, completes the roulette in #171): the 3D revolver
  covers the board during the show: the intro, then each participant in turn, "aim" until the
  server has resolved the shot, then click or bang, with cylinder, click and bang sounds. A dark
  board shows an anonymous silhouette. A hit replaces the elimination gong, the winner flourish
  waits for the show, and a board that joins mid-show or falls behind shows the current shot.
- Russian roulette, settings and phones (#178, part of #171): a "Russian roulette" round setting
  in the start modal and the organizer's Rounds panel. During the round players see whether they
  still need a kill to stay out of it (new own-view field `me.rouletteSafe`). During the show a
  participant sees "You are in the roulette…" and then "Click. You survived." or "BANG. You are
  out." (with a buzz where supported), everyone else sees "The hunt is paused", and reporting is
  disabled. A roulette death says so on the player's own screen.
- Russian roulette at round end, backend (#177, part of #171): with `"roulette": true` in the
  round settings, every living player without a confirmed kill in the round takes one 1/6 shot,
  one at a time, at the end of each round. The hunt pauses during the show, the public board gets
  the show (anonymous while the board is dark), and results and the recap say "Russian roulette".
  The sweep now runs every second so each shot reaches the board on time.
- Rounds, settings and countdowns (#176, part of #171): the start modal's Game options has a
  "Rounds" section (off by default; minutes, default 20; "Shuffle everyone's targets" ticked by
  default and "Shuffle everyone's missions"), and the organizer's in-game view has a "Rounds"
  panel with the round number, its countdown and the same settings, to change them or turn rounds
  off and on, saying that rounds run by themselves and that changes apply from the next round.
  Players (Hunt), the lit live board and both dark boards (a small "Round N" line under the numbers
  or under the clock) show "Round N" with its countdown, labelled apart from the game's "Time
  left"; it counts from the server's time, so it is right after a reload, and shows "Next round…"
  for the moment between zero and the server's round end. A new round arrives live: Hunt updates,
  a cancelled report disappears and the "Were you eliminated?" banner closes. Games without rounds
  show nothing new. Playwright: `rounds.spec.js` (real backend: setup, mid-game change, reload, a
  real one-minute rollover) and `rounds-board.spec.js` (stubbed lit and dark boards).
- Rounds, backend (#175, part of #171): an optional repeating clock for the whole game. `PUT
  /api/games/{id}/rounds` with `{"minutes": 1..240 | null, "reshuffleTargets", "reshuffleMissions"}`
  (organizer, lobby or active). Round 1 starts with the game; when a round reaches zero everything
  happens by itself in one revision-checked write: every unanswered elimination report is cancelled
  (a late answer gets the usual error), then, if chosen, all living players get new targets
  (circle, random or team rules, avoiding their current target where possible) and/or new missions
  (all enabled missions used before any repeats), they get the "You have a new target or mission"
  notice, and the next round starts. A new length applies from the next round, the reshuffle choices
  are read when the round ends, turning rounds on during the game starts a round now and turning
  them off stops the clock. An effect that cannot be applied (no enabled mission, fewer than two
  players alive) is skipped and the round still rolls over. The game timer wins if both are due.
  Expiry is lazy plus the sweep, so it survives restarts and happens exactly once; after downtime
  one round end is applied and a fresh round starts. Every role gets `round: {number, endsAt,
  remainingSeconds} | null` (also on the public board, which never says what a round end does), the
  organizer also `rounds: {minutes, reshuffleTargets, reshuffleMissions}`. Games without rounds are
  unchanged. Settings UI is #176; Russian roulette hooks in at `OnRoundEnd` (#177).
- Random targets (#174): under **Game options** in the Start game modal the organizer can choose
  **Random** instead of **Circle**. Several players can then hunt the same person, never a
  teammate, and when a target is out all their hunters get a new random one. Hunters sharing a
  target can report at the same time. The notice after a reroll now reads "You have a new target
  or mission". Also fixed: a player nobody was hunting (possible in lopsided team games) could
  not withdraw.
- Dark live board, UI (#173): **Game options** in the Start game modal can darken the board when
  a chosen number of players are left, showing numbers only or nothing but eyes in the dark and
  a clock. The organizer can darken or light the board and change the settings during the game.
  Going dark plays a "Lights out" moment with its own sound.
- Dark live board, backend (#172): the organizer can have the board go dark when X players are
  left alive (`PUT /api/games/{id}/blackout`) or by hand (`POST /api/games/{id}/blackout/state`),
  showing only alive/out numbers (`counts`) or nothing but the clock (`black`). While dark,
  neither the public board nor any player's response says who is alive. Off by default. The
  public board gains `dark` (`null` while lit). The UI is #173.
- Standalone 3D revolver scene for the Russian roulette show (#179, part of #171):
  `<RevolverScene phase target onPhaseEnd />` in `frontend/src/roulette/`, built with three.js
  (modelled on a S&W Model 29 .44 Magnum: blued steel, wood target grips, lime accents). Phases: an 8 s intro (cylinder swings out, every chamber
  emptied, one round loaded, cylinder closes), aim (spinning cylinder and the target's photo,
  name or initials, or an anonymous silhouette; holds as long as the parent wants), click and
  bang (muzzle flash, recoil, target marked). three.js is a lazily loaded chunk, so the main
  bundle only grows by the small wrapper and 2D fallback. A 2D fallback plays the same phases
  without WebGL, reduced-motion users get no flash, recoil or spinning, and GPU resources are
  released on unmount. A dev-only preview page at `#/dev/revolver` (not in production builds)
  steps through the phases. The scene is not wired into any game screen yet (#178, #180).
- Roadmap section for the endgame and game modes (#171): dark live board, random targets,
  rounds with automatic reshuffles, and Russian roulette. Planning only; nothing ships yet.
- Organizer can remove or eliminate a player during an active game (#167, part 2 of 2 after
  #166), for people who go home and forget to withdraw. Two roster buttons for every living
  player, each with a confirmation ("<name> leaves the game; their hunter gets a new target
  and mission. No kill is counted. This cannot be undone."): **Remove** (status `withdrawn`,
  `DELETE /api/games/{id}/players/{player}`, which now branches on the game status) and
  **Eliminate** (status `eliminated`, new `POST /api/games/{id}/players/{player}/eliminate`).
  Neither credits a kill: both work like a confirmed withdrawal in one revision-checked
  write. The hunter inherits the victim and mission, the winner check and team-circle or
  fallback repair run (so removing down to one survivor or one team ends the game), pending
  claims involving the player are cancelled and their pending withdrawal request is dropped.
  The player's record is kept and marked. The affected player sees "The organizer removed
  you from the game" or "The organizer eliminated you" in their own view only
  (`me.removedByOrganizer`); the hunter gets the same dismissible new-target notice as after
  a reroll. Team results and the recap show "Eliminated by the organizer" or "Left the game"
  and never a killer; organizer eliminations are not counted as kills or as recap
  elimination awards. 403 for players, 404 for an unknown player, 409 when the game is not
  active (an ended game stays 409) or the player is already out.
- Organizer can remove a player from the lobby (#166, part 1 of 2; the in-game variant is
  #167): a **Remove** button on every roster row while the game is still in the lobby, with
  a confirmation ("Remove <name> from the lobby? They can join again with the lobby code.";
  no undo). `DELETE /api/games/{id}/players/{player}` (organizer only, 204) removes the
  player completely in one revision-checked write: roster, team membership, pending
  withdrawals and the live player count; their photo object is deleted best effort (a
  storage failure never fails the removal). Their access tokens and remembered sign-ins stop
  working, and their open tab shows "You were removed from this lobby" with a **Join again**
  link instead of a sign-in loop (the 401 carries `code: "player_removed"`). Nobody is
  blocked: the same person can join again with the lobby code as a new player. 403 for
  players, 404 for an unknown player, 409 once the game has started or ended. Display
  numbers are now one past the highest existing number, so a number is never reused after a
  removal.

### Changed

- Invitation code hidden from players (#150, part of #142, decision 9): the game invitation
  code is **UI only** hidden. Players no longer see it in the lobby, in an active game, as an
  eliminated or withdrawn player, or after the game ends; the "Game invitation code" stat
  and copy button on the game page are organizer-only, and the organizer still sees the
  code, the QR and the copy buttons. The return page and home no longer print the code on
  player entries (organizer entries keep it), the sign-in-again form no longer shows it
  (it is still sent in the request), and the recovery-code **Copy** (modal and the inline
  `registration_incomplete` fallback) now copies only the private player code, no longer
  `Lobby: <code>`. Explicit product-owner decision: the **API keeps returning
  `invitationCode` to players** (private-code login and saved games need it), an
  exception to the rule that a role must not receive data it may not see.

### Added

- Recovery code as a lobby modal (#145, part of #142, decision 4): **Join game** now goes
  straight into the lobby in one tap (there is no "Continue to game" step after
  registering). The one-time recovery code opens in a modal over the lobby ("Save your
  recovery code", **Copy**, **I've saved it**) that the backdrop and Esc do not dismiss.
  The plaintext code is kept in this tab's `sessionStorage` under `elimin8.recovery.<gameId>`
  (never `localStorage`), so a reload before acknowledging shows the modal again and
  **I've saved it** deletes it for good. A failed optional photo upload is noted in the
  modal and can be retried from the lobby's photo panel. The inline
  "I saved it; recover my player" fallback stays on the join page for
  `registration_incomplete` only, as there is no lobby to land in. The remembered-game
  "Continue to game" resume button is unchanged.
- Return page (#144, part of #142, decision 3): `#/return` is the one place for coming
  back to a game. It has the private-code form (game invitation code and private player
  code, which admits the same player to `#/player/<id>`) and the **Return to a game**
  list of games this device remembers and this tab can open, with an empty state. The
  home page swaps its inline saved-games list for a **Return to a game →** button, and
  the join pages' "Already playing?" link (added in #143) now has somewhere to go. The
  organizer page keeps its own list. This closes the gap where a new browser with no
  remembered game had no screen for the private-code form.
- Two-step join (#143, part of #142, decisions 1 and 2): `#/player` is only the lobby
  code and **Continue**, which checks the code first so a wrong one is rejected there;
  `#/join/<CODE>` (also the QR target) shows "Joining <game>" with first name, surname,
  the optional photo and **Join game**. A bad or stale code explains itself with a way
  back, a started or ended game points returning players to `#/return`, and a browser
  that already joined the lobby sees "You're already in as <name>" with Continue or
  Register a different player. The private-code panel and the saved-games list leave
  the join pages for a small "Already playing?" link to `#/return` (built in #144; the
  link may 404 until it lands). New unauthenticated `GET /api/join/{code}` returns only
  `{name, joinable}` for an open lobby, `404`/`400` for an unknown or invalid code and
  `409` `game_started`/`game_ended` otherwise, never the game id or players, with its
  own budget of 60 lookups a minute per client address (and `429` with `Retry-After`).
  The remembered-games metadata now also keeps the player's own display name so the
  page can say who this device is.
- Organizer reroll (#151, part of #142, decision 10): a safety valve while a game is active. **Reroll** on a living player's roster row gives that player a new target and mission: they keep their hunter, their current victim is moved to a random team-safe place elsewhere in the circle, so exactly three players' targets change (the player, the victim's new hunter, and the victim), and the other two keep their missions. **Reroll all** re-deals the whole living circle (team-safe, falling back like elimination repair when no safe circle exists) and every mission. Both ask for confirmation that states what changes. New `POST /api/games/{id}/players/{player}/reroll` and `POST /api/games/{id}/reroll` (organizer only, one revision-checked write); they answer 409 with a clear message when no different valid placement exists (too few players, or in a team game the player's next target would be a teammate), outside an active game, or "Wait until <name> has answered" while an affected hunter has a pending claim. Affected players get `me.assignmentChangedAt` on their own view only and see a dismissible "The organizer gave you a new target or mission" notice on Hunt with one vibration (dismissal is remembered per reroll); it never says why or who else changed. Go tests cover the invariants (one cycle, exactly three changes, hunter unchanged, team-safe, fallback, refusals, no marker leak); Playwright `reroll.spec.js` added (not run).

### Changed

- Single-player reroll now works in 2-team games (#159, follow-up to #151, #142 decision 10): the circle alternates there, so the player's next-next target was always a teammate and the reroll was always refused. When moving the player's victim B elsewhere is impossible, B is swapped with a random living teammate D of B instead (D is never the player's hunter): the player keeps their hunter and gets D, and exactly four players get a new target (the player, D, D's old hunter and B) while the circle stays one team-safe cycle. The move (three changes) is still tried first. The same pending-claim rule applies to all four, naming who must answer; a 409 is returned only when neither path works (for example a 4-player 2-team game, where the only teammate of B is the player's own hunter). The roster confirm text now says "a few other players get new targets" because three or four players can be affected. Individual games and fallback targeting are unchanged.
- The player's **Team** panel shows teammates as the live board's tiles (#149, part of #142, decision 8): photo or initials, full name and live status (Active, Eliminated or Withdrew), with eliminated and withdrawn teammates dimmed as on the board, and the player themself included and marked "You" (default, unconfirmed). It updates over the existing live game updates without a reload. The board's tile moved into a shared `BoardTile.jsx` used by `Board.jsx` and `Teams.jsx`. `me.team.members` is now a `TeamMemberView` `{id, name, status, photoUrl}` (`status` is `active | eliminated | withdrawn`; `VictimView` is unchanged); photos and statuses of started-game players are already public on the board, so nothing new is exposed. Go tests cover the status values; Playwright `team-panel.spec.js` added and passing against an isolated Docker stack.
- The death-confirmation banner shows how the victim supposedly died (#147, part of #142, decision 6): "**<Killer>** says they got you with the mission:" followed by the quoted mission text (wraps at 360px), then Accept / Decline. The killer's current mission is snapshotted onto the claim when `POST /api/games/{id}/eliminations` reports it (`Elimination.Mission`), so it stays the reported one even if the killer inherits another before the victim answers; accepting keeps that snapshot, so the receipt (`me.elimination.mission`) matches the banner. `GET /api/games/{id}` now returns eliminations as an explicit `EliminationView` with a `mission` field set only on a **pending** claim and only for the victim, the killer and the organizer; other players, the board, recap, killboard and public views never carry it, and the model's `json:"-"` tag is unchanged. Pending claims stored before this change have no snapshot and fall back to the killer's current mission at view time (and at accept time).
- Photos are fully optional (#146, part of #142; reverses #126's photo gate and #124's lobby nag): the server no longer refuses to start a game while a joined player lacks a photo (the 409 `missingPhotos` response is gone), the Start game modal no longer lists missing photos or disables **Start** for them, and the lobby no longer shows "Add a photo so your hunter can find you". Players can still add, change or remove a photo, and organizers can still manage photos from the roster. Every surface that shows a player renders the shared `PlayerAvatar`, so a player without a photo shows initials on their colour: the team panel and the Start game modal's team editor now show avatars, and the recap winners use `PlayerAvatar` too (initials such as "JF" instead of the first two letters). Teammates in the player's own `me.team.members` gain `photoUrl` once the game has started (photos of started-game players are already public on the board). New Go test for starting without photos; Playwright specs updated (not run).
- The in-game menu's **Board** tab now shows exactly the TV live board (#148, part of #142): photo or initials tiles, display numbers, status, timer, elimination moments, sound, fullscreen and the post-game recap, fed by the public `GET /api/board/{id}` and MQTT `boards/<id>/updates`. `Board.jsx` takes an `embedded` prop that only changes sizing (a bounded-height card inside the app chrome, fullscreen shows just the board, the browser tab title is left alone); it scrolls at phone width like the TV page.
- Hamburger menu for the active game (#127, part of #118): a player in an active game gets a **Menu** button (accessible dropdown: `aria-expanded`/`aria-controls`, focus trap, arrow keys, Escape closes and returns focus, outside click closes) with four sections, one visible at a time: **Hunt** (default: victim, mission, report/confirm eliminations, timer), **Team** (team games only: your team), **Board** (Kill Board) and **Me** (your photo, withdraw). The chosen section survives a refresh (kept per game in `sessionStorage`; the URL hash is the router). An incoming "were you eliminated?" request switches to Hunt. Lobby, finished-game and organizer screens are unchanged. Frontend only; Playwright player specs open the right section first (`tests/helpers/gameMenu.js`).
- Start game modal and photo gate (#126, part of #118): the lobby's inline Individual/Teams toggle and team editor are replaced by a **Start game** modal for the organizer (usable at phone width). Step 1 picks **Individual** (summary, then **Start**) or **Teams** (number of teams, then **Randomize** with **Reshuffle**, or **Assign manually** with add/rename/delete team and per-player team selects; editable after a shuffle). Players never choose or create teams; they still see their own team once the game starts. Start is disabled while any joined player has no photo and the modal lists them with add/replace-photo controls. Closing the modal starts nothing and keeps whatever was already saved (the chosen mode and randomized teams). `POST /api/games/{id}/start` now returns 409 `{error, missingPhotos: [{id, name}]}` when any joined player has no photo (invited players who never joined are ignored), after the existing roster/mission/team checks. The seed tool uploads a generated placeholder photo for each seeded player so seeded lobbies stay start-eligible.
- Player hunt view (#125, part of #118): during an active game a hunting player sees "The game is on" (game name and countdown), a hero card with the victim's large photo (initials placeholder when none), full name and, in team games, the victim's team name, then the mission and the elimination report. The participant count, invitation code, started date and TV board link are no longer shown to players while the game is active (the organizer view is unchanged). `GET /api/games/{id}` for a player adds `me.victim.photoUrl` and `me.victim.teamName` (team games only) for the caller's own victim only; no other response carries them. The card refreshes live on reassignment.
- One-screen join (#124, part of #118): the join form (lobby code, first name, surname) gains an optional photo (take or choose, with a preview, reusing the existing resize/upload pipeline). On **Join game** the player is registered, the photo is uploaded straight away, and the "Save your recovery code" box with its copy button appears on the same screen under the now read-only form; **Continue to game** enters the lobby. A failed photo upload never loses the registration (the screen says so and the lobby offers a retry). The separate recovery-code screen is gone; "remember this device" is unchanged. In the lobby, a player without a photo sees a prominent "Add a photo so your hunter can find you" nag above the upload control, hidden once a photo is set. No backend change.
- Players now join with a required first name and surname (#122, part of #118). `POST /api/join` takes `firstName` and `lastName` (the bare `name` field is gone; 80 characters together, each non-empty) and the stored/displayed `name` is the derived "First Last". Player, participant and victim views gain `firstName`/`lastName` next to `name` (nothing new is exposed to anyone who could not already see the name). Existing players stored with only a name are split on the first space when read, so no migration is needed. The join form has two fields; the seed tool and Playwright join helpers use the new payload.

### Fixed

- Team membership no longer leaks in the lobby (#149, part of #142): `me.team` is returned only once the game has started (active or ended). Before, a player could see their team, including invitees who never joined, as soon as the organizer saved teams. The saved setup is a draft until Start, and the Team menu section and lobby team panel now appear only while `me.team` exists. Go tests cover lobby absence, exclusion of invitees who never joined and own-team-only.
- The Playwright suite is green on `dev` again (#155, tests only, no product change): the board "fits without scrolling" check, the team-setup rename and the elimination-banner layout check no longer race the UI (they wait for the grid re-fit, the Reshuffle round trip and the page scroll respectively), and the manual team-assignment spec uses four players (two teams of two), because the server correctly refuses a 2-vs-1 split of three (no team-safe victim circle).
- Playwright specs left stale by the playtest redesign are updated to the intended behaviour (#139, part of #118): the withdrawal spec expects participant entries with `firstName`/`lastName`, the self-join spec waits for the hunt heading "The game is on", and the team specs (`teams`, `team-victim-audit`) allow only `me.victim.teamName` (via `tests/helpers/teamPrivacy.js`, mirroring Go `TestTeamPrivacy`) while still failing on a team name anywhere else, and the board spec allows only this game's anonymous photo requests (`/api/games/{id}/photos/{photoId}`) alongside the public board paths. Tests only; not run against the Docker stack, so confirm with `make frontend-test`.
- The "Were you eliminated?" confirmation is no longer easy to miss (#128, part of #118,
  a playtest bug): the inline prompt far down the page is replaced by a banner pinned to
  the top of every game screen (Hunt, Team, Board, Me) while a claim against the player is
  pending. It has **Accept** and **Decline** right in it, appears live over MQTT and is
  there on load or when the app is opened later, announces itself through an always-present
  `aria-live="assertive"` region, vibrates the phone once per claim where supported, shows
  an answer error inside the banner (the claim stays open) and disappears when the claim is
  answered or cancelled. Dark red with white text, equal-weight buttons, fully visible at
  360px without covering the menu button. The hamburger-menu stopgap that jumped to Hunt
  when a claim arrived is removed.
- Team games ended too early (#121, part of #118): a team holding a majority no longer wins while another team still has active players. When no team-safe circle exists, hunters use fallback targeting (the killer inherits the victim's victim unless a teammate, otherwise the living opponent with the fewest hunters; ties go to the lowest player number), so several hunters may share a victim. The game ends only when one team remains. No API shape change.

### Added

- Teams on the final results (#123, part of #118): for ended team games `GET /api/games/{id}/result` and the recap (`/api/board/{id}/recap`) include `teams` (winning team first; per member photo, confirmed kills and `survived` / `eliminated` with `eliminatedBy` / `withdrew`). Lobby and active games never expose membership, kills or fates; individual results are unchanged; manual endings still return 404. The results screen and TV recap render a team card per team.
- Download/share the lobby QR code (#120, part of #118): the organizer's invite panel has a **Download QR** button that renders a 1024px PNG client-side (QR with quiet zone, game name and lobby code underneath) saved as `elimin8-<code>.png`, and a **Share QR** button that opens the native share sheet where the browser supports file sharing. No backend change or new dependency.
- App icon (#119, part of #118): original SVG favicon (crosshair with an "8" in the app palette), 180px `apple-touch-icon`, 192/512px PNG icons and a `manifest.webmanifest` in `frontend/public/`, linked from `index.html`, so browser tabs and "Add to Home Screen" show an Elimin8 icon. Nginx serves the manifest as `application/manifest+json` (explicit location, as the stock MIME table lacks `.webmanifest`).

### Verified

- Dynamic targets and missions (#107): reconciled the roadmap with existing current-target enforcement, mission/target inheritance and team-circle repair. Added regression coverage rejecting a former, still-living target after either elimination- or withdrawal-triggered repair, with no persisted mutation or notification. Existing player API/UI inheritance and stale-claim tests are mapped in the roadmap; gameplay is unchanged.

### Removed

- The Kill Board (#148): `frontend/src/KillBoard.jsx`, `GET /api/games/{id}/killboard` and its service, model, controller and tests, replaced by the live board in the Board tab. The organizer's in-game view no longer has a separate Kill Board panel either; the organizer uses the TV board link.
- Organizer player pre-add/bulk invitations and `POST /api/games/{id}/players` (#95). Shared lobby QR/link/code and player self-join are the registration path. Joined rosters, photo moderation, legacy stored-player code recovery and confirmed organizer recovery-code reset remain; only freshly reset codes are shown/copied. Historical unjoined-player regressions now use persisted controller fixtures outside production routes.

### Added

- Player self-join UI (#91): **Play** accepts a lobby code and unique display name;
  `#/join/<invitationCode>` prefills the same form. New players see their private
  recovery code once with copy/save guidance. Remembered lobbies first exchange
  their game-scoped cookie, then resume through a bearer-proven join, without
  creating another player. Shared devices can explicitly register a different
  player; lost cookies have a separate private-code recovery form that remains
  usable after a game starts or ends. Uncertain registration responses explain
  how to resume safely. Organizer pre-add remains available; shared QR is #92.

- Development seeder CLI (#96): explicitly invoked `backend/cmd/seed` creates ready individual/team lobbies through the real self-join, mission and team APIs. A private, origin-bound `.dev-seed.json` checkpoints credentials and reuses successful work; confirmed missing examples are recreated after a database reset without touching unrelated games or photos. Uncertain creations stop for recovery instead of blindly duplicating data. Docker/`make dev` integration is delivered separately in #97.

- Local dev tooling (#105): `make dev` starts the stack and prints every local URL. Sample-data seeding stays planned in #96/#97. The stack now includes a mongo-express MongoDB web UI (`MONGO_UI_PORT`, default 8081, basic auth from required `MONGO_UI_USERNAME` / `MONGO_UI_PASSWORD`) and turns on RustFS's built-in console (`PHOTO_STORAGE_CONSOLE_PORT`, default 9001, `/rustfs/console/`, photo storage keys). Both bind to 127.0.0.1 only. `make up`, `make dev` and `make e2e-up` first run a host-port preflight (`scripts/check-ports.sh`, `make preflight`). It replaces Docker's unclear "port is already allocated" error with the clashing port, the `.env` variable to change and the Docker container holding it, and it never edits `.env`. **Existing `.env` files must add `MONGO_UI_USERNAME` and `MONGO_UI_PASSWORD`**, and must free or override ports 8081 and 9001.
- Shared organizer lobby invitations (#92): a QR code, readable join link and lobby code with copy controls. The link uses the organizer page's actual origin and port and carries no private credentials. Readable invitations remain available if QR rendering or clipboard access fails. Player entry is delivered separately in #91; legacy organizer pre-add remains until #95.
- Self-join backend (#72, part of #70): `POST /api/join` registers a player in an open
  lobby from the shared invitation code and a display name that is unique in the game
  (Unicode-normalized, case-folded and whitespace-collapsed, so "Alex", " alex " and
  "ＡＬＥＸ" collide). The registration is one revision-checked write, so concurrent
  joins across API instances and a racing start or end are decided exactly once. It
  returns `201` with the player's admission, a one-time `recoveryCode` and the existing
  30-day remember cookie, or `409` `name_taken` / `lobby_closed`. A valid same-game
  player bearer resumes that player without creating anyone, a recovery code or a
  cookie. A registration that commits but cannot finish signing in returns the
  recovery code in a `registration_incomplete` error. The organizer pre-add route is
  unchanged. Entry UI (#91) and retiring pre-add (#95) are separate. `golang.org/x/text`
  is now a direct dependency (it was already in the module graph).
- Remembered player games in the browser (#84, completes #71): after a restart a
  player's games are listed as remembered on this device and each opens by
  exchanging its HttpOnly cookie for a fresh admission, restoring the same player
  without a code. Only non-secret metadata (game id, name, invitation code) is kept
  in `localStorage`; private codes, remember secrets and hashes are never stored, and
  remembering two games never overwrites either. An open game renews its short-lived
  admission before it ends or when it is rejected, without rejoining or extending the
  30 days. A lost cookie, expiry, revocation or an organizer code reset shows a
  recovery form (invitation code pre-filled) that returns the same player and sets the
  cookie again. **Sign out of this game** revokes the credential on the server first
  and clears only that game; if the server can't be reached the player stays signed in
  and is told. Organizer access is unchanged.
- Backend build revision (#98): public read-only `GET /api/version` returns `{"revision": "<sha>"}` with the revision embedded at link time, or `unknown` when absent, so a stale Docker image can be told from current source. `make up`/`make build`/`make backend-run` embed the git short SHA (Dockerfile `BUILD_REVISION` build arg wired through Compose). The response contains no paths, hosts, URLs, credentials or env values. Health semantics, host-port overrides and `MONGODB_URI` are unchanged.
- Post-game recap UI (#42): once a game has ended, the public board (`#/board/<id>`, no login) and the organizer/player game pages show a recap with a winner hero, kill leaderboard (ties shown as ties), elimination timeline with `mm:ss` offsets, award cards and a game summary, with empty states and a data-table fallback. On the board it replaces the player grid ("Show players" toggles back). It consumes the existing recap routes and shows subjects only, never killers. Reduced motion disables the staggered reveal. Winners come from the server-calculated result, including team survival wins and timer ties with zero kills. Both recap routes expose only winner kind, ID and name after the game ends.
- Remembered player session exchange and revocation (#83): matching-origin POST
  `/api/games/{id}/session` returns short-lived player admission without extending
  the original 30-day cookie. DELETE revokes that credential and its linked
  admissions, clears only its game cookie and returns 204, including missing
  cookies. Session-backed HTTP/MQTT access and mutation retries enforce expiry,
  regeneration and revocation. Browser restoration/recovery remains #84.
- Public board recap API (#85): unauthenticated `GET /api/board/{gameId}/recap` returns the same payload as the authenticated recap for ended games (409 before the end, 404 for unknown ids), reusing `RecapOf`, the board's per-IP rate limit and `Cache-Control: no-store`. Tests assert the exact keys and that no killer, mission, target, code or team-membership data appears.
- Remembered-player credential foundation (#82, part of #71): player code login
  sets a game-scoped 30-day HttpOnly, SameSite-protected cookie, Secure over HTTPS
  or an explicitly trusted TLS proxy. Only hashes and fixed-expiry metadata are
  stored in a separate MongoDB collection with TTL cleanup. Validation checks
  application expiry and current player version; remember secrets never authorize
  bearer routes or appear in JSON. Browser logins validate Origin, and Nginx now
  preserves Host/port. Exchange and browser restoration remain #83/#84.
- `make reset` (#76): destructive local reset that runs `docker compose down --volumes --remove-orphans` for this Compose project only (honors `COMPOSE_PROJECT_NAME`), deleting the MongoDB and RustFS volumes (games, access records, photos) and the local seed marker, and leaving the stack stopped and empty with no reseeding. Repeatable. `make clean` is now an alias for it, so there is one cleanup implementation.
- Persistent private elimination notice (#74): after a victim accepts an elimination, their own game view gains `me.elimination` (`killer`, `mission`, `confirmedAt`) and the player page shows an "Elimination notice" panel that survives reloads and game-ending kills. The mission is snapshotted at acceptance (before the transfer) and never serialized in the shared `eliminations` list; legacy eliminations report `mission: null`. No other role sees the killer/mission relationship, and no push, service worker or OS notification is added. Existing dynamic-target and team-repair tests still pass; the ROADMAP notification item is ticked.

### Fixed

- Flaky board photo layout test (#103): the 2px tile shift in `photos.spec.js` came
  from the Google web font swapping in late (`display=swap` makes the board header 1px
  taller), not from photos. The test now blocks the web font so it keeps the fallback
  font throughout, and keeps the exact no-shift check. Test-only change; the one-time
  load shift for board viewers is unchanged.
- Browser player logins through the Vite dev proxy failed with 403 (#84): the proxy's
  string shorthand sets `changeOrigin: true`, which rewrites the Host header, so the
  backend's same-origin check (added with remembered sessions) never matched. The proxy
  now uses the object form with `changeOrigin: false`, as the backend README already
  assumed. Docker and Nginx were not affected.
- Reconcile Phase 1 documentation with shipped behavior (#46): correct
  usage and privacy descriptions for teams, timers, kill counts and board
  access, and add a [capability-by-capability verification checklist](ROADMAP.md#phase-1-implementation-and-verification)
  with merged implementation, regression tests and remaining runtime checks.
- After a team game starts, a player's own-team list (`me.team.members`) no
  longer includes invitees who never joined (#51). Lobby setup can assign
  unjoined invitees to a team, but starting freezes the roster to the joined
  participants. Included teammates stay listed after elimination or
  withdrawal, and the lobby view and the organizer's configuration are
  unchanged.
- The browser suite no longer fails with HTTP 429 from its own fixture logins (#45). The anonymous login limit (30 per minute per address) stays the default; `LOGIN_RATE_LIMIT_PER_MINUTE` can override it, bounded to 1-600 (invalid values keep 30), and `compose.e2e.yaml` / `make e2e-up` set 600 for the isolated test stack only. Added tests for rejection, Retry-After and the bounds.
- Pending elimination reports are now cancelled when team-circle repair gives
  the killer a different target (#49). Previously a report whose killer and
  victim were both still alive stayed pending, could not be accepted, and
  blocked the killer from reporting the new target. The check runs in the same
  revision-checked mutation as the transfer, so reconnects see the persisted
  cancellation.
- In team mode, a lone surviving player is now recorded as a win for their
  team (#44). `detectWinner` handled "one player left" before checking the
  game mode, so a team game ended with a player winner while the result still
  listed team standings. Individual mode is unchanged. Games that already
  ended this way keep their stored winner.
- Clearing the game timer and deleting all teams did not persist in MongoDB
  (#43): the repository used only `$set` with BSON `omitempty`, so a cleared
  field stayed stored and reappeared on the next read. `Save` now `$unset`s
  every absent top-level game field in the same revision-filtered atomic
  update, leaving `publishedRevision` (the outbox) untouched.
- Player mutations now revalidate the caller inside the revision-checked game write (#50). A report, response, withdrawal request or confirmation authorized before an organizer reset the player code, or whose access expired while it waited, is rejected as unauthorized and changes nothing, including after a revision-conflict retry. Actions committed before the reset stay valid, and new credentials work. Fresh requests, game scoping, organizer permissions and MQTT revocation are unchanged.

- `MONGODB_URI` in `compose.yaml` pointed the backend at Mongo's
  host-remapped port instead of its container-internal port. Compose port
  mappings (`host:container`) only affect connections from the host; traffic
  between containers on the Compose network always uses the container's own
  port. Whenever a developer remapped Mongo's host port to resolve a local
  conflict, the backend could no longer reach it. `MONGODB_URI` now always
  targets `mongodb:27017` regardless of the host mapping.

### Changed

- Browser fixture preparation (#93): one shared self-join helper registers distinct players through `POST /api/join`, and the seven core gameplay specs now use it without changing their gameplay or privacy assertions. Historical unjoined-invitee coverage is isolated as a temporary legacy fixture for #95; organizer pre-add is not retired.
- Login and game-creation rate limits are now keyed by a validated client
  address instead of the socket peer (#52), so players behind the Compose
  Nginx proxy no longer share one bucket. `TRUSTED_PROXIES` (comma-separated
  IPs/CIDRs; default empty = trust nothing, ignore `X-Forwarded-For`) lists
  the proxies whose forwarded header is believed; it is read right to left,
  skipping trusted hops, and a malformed value stops startup. A fixed
  aggregate cap of 600 attempts per minute per endpoint still bounds code
  hashing across many clients. 429 and `Retry-After` are unchanged.
  `compose.yaml` trusts the private Docker ranges by default.

- Browser fixture preparation (#94): remaining real player setups use the shared self-join helper, and the game lifecycle exercises manual player registration. Synthetic board/photo/recap views and all recovery/privacy assertions remain; one named legacy excluded-invitee fixture awaits #95.

- `make dev` now explicitly runs the development seeder after Compose/API readiness (#97), preserves project and host-port settings, prints seeded links, and shares `SEED_MANIFEST` with reset. The separate tooling image/profile is absent from ordinary startup; repeat/failure progress stays in the local credential artifact.

### Added



- Built-in mission presets (#75): organizers can select laugh, high-five,
  Cheers and selfie tasks in the lobby, then explicitly add them to that
  game's mission list alongside custom entries. They use the existing
  enable/disable and assignment rules, remain hidden from players and public
  views, and do not alter another game's missions. Rejected saves retain the
  selection for retry; successful saves clear it before the game refresh.
- Public live board UI (#39): `#/board/<gameId>` is a full-screen, read-only
  wall display for a TV or phone, with no login and no app chrome. It reads
  only the public board endpoint and subscribes anonymously to the board
  topic (one refetch per `board.updated`, no polling, a visible
  "Reconnecting…" state). Each player is a poster tile showing their picture
  (initials for now) with their name and a text status; display numbers are
  not shown. Active tiles glow, eliminated tiles are dimmed with a red X,
  withdrawn tiles are grey and dashed. Tiles are sized to fit the screen from
  2 to about 100 players without scrolling on a TV. Includes lobby, active and
  ended ("Game over", survivors tagged) states, a friendly 404 screen, a
  fullscreen button, and a copy-board-link button in the organizer and player
  game views.
- Player photo UI (#41): a **Your photo** panel for joined players with
  **Take a photo** (front camera on phones) and **Choose a photo**, a preview
  in the shape of a board tile, and nothing uploaded or public until it is
  confirmed. The browser shrinks photos to at most 1200 px before upload, so
  camera photos never hit the 5 MiB or 25 megapixel limit and EXIF never
  leaves the device. Errors from the server are shown inline, the panel says
  the photo is public on the board and deleted 24 hours after the game ends,
  and uploads stop once the game has ended. Organizers get an avatar per
  roster row with Add, Replace and Remove. Photos now fill the live board
  tiles (the public board payload gained an optional opaque `photoUrl` and a
  photo change republishes the board), with initials as the fallback and the
  same dimming and X for eliminated players. Shared `PlayerAvatar` component
  for the recap to reuse.
- Board elimination moment (#40): a live elimination flashes and shakes the
  tile, sweeps a red X across it, dims it and ticks the active count down,
  with a low synthesized Web Audio gong. Withdrawals get a quieter grey
  fade and no sound; the end of the game plays a winner flourish and a
  short chord before the "Game over" banner. Several eliminations queue and
  play in order, speeding up after the first three so a burst takes about
  11 s at most. Nothing animates or sounds on first load, reconnect catch-up
  or tab wake-up. Sound sits behind a "Tap to enable sound" gate with a
  remembered choice and a mute toggle, works when audio or `localStorage` is
  blocked, and `prefers-reduced-motion` swaps the motion for a short fade.
- Optional player photos, delivered as three backend slices of #37 (the photo
  UI is #41, below):
  - Private local RustFS object storage in Compose and an S3 adapter (#53).
    Native development can leave storage disabled.
  - Authorized photo upload, replace, remove and read (#54): JPEG/PNG/WebP up
    to 5 MiB is decoded, rotated, stripped of EXIF/GPS and re-encoded as a
    JPEG of at most 400px. Players manage their own photo, organizers any
    player's; reads use opaque IDs and never expose bucket paths.
  - Restart-safe retention (#55): photos expire 24 hours after the game ends
    (`PHOTO_RETENTION_HOURS`), expired reads return 404 before the sweep
    runs, and a startup plus periodic sweep deletes every object under the
    game's prefix, including replaced and orphaned uploads.
- Post-game recap endpoint (#38): `GET /api/games/{id}/recap` (organizer and
  participants, ended games only) returns the summary, leaderboard,
  elimination timeline and awards, naming subjects but never killers or
  pairs. Withdrawals appear in the timeline and are not kills.
- Game results (#20): when a game ends, the server stores the final result
  once and serves it to everyone in the game; a results screen shows the
  winner or winners, ties and standings with confirmed kills.
- Winner detection (#19): the server ends the game when one player (or one
  team, including a team with an unbeatable majority) remains, after every
  confirmed elimination and withdrawal.
- Privacy-safe Kill Board (#18): `GET /api/games/{id}/killboard` lists names
  and active/eliminated/withdrawn status in name order, with a live panel in
  the game view.
- Confirmed player withdrawals (#13): two-step withdrawal that is not a kill;
  the withdrawing player's hunter inherits their victim and mission.
- Private kill tracking (#14): accepted eliminations increment the killer's
  confirmed kills in the same revision-checked write. Totals feed the
  results and are not exposed elsewhere.

- Public live board API (#36): `GET /api/board/{gameId}` and an anonymous,
  read-only MQTT topic `boards/{gameId}/updates` expose only names, status, a
  stable display number, the active count and the timer, so a TV can watch a
  game from a link. New game ids are 26 characters (130 bits) because the id
  is now the board link; older 120-bit ids keep working. The topic only fires
  when the visible board changes, so private revisions (such as a pending
  elimination report) do not leak timing.
- `dev` integration branch and a documented `feature/* -> dev -> main` flow
  (see `CLAUDE.md`). `main` is only changed by human-approved PRs from `dev`.
- Multi-agent ticket workflow: `/orchestrate-tickets` skill (slices work into
  ~150k-token issues, dispatches workers, tracks PRs, resolves conflicts),
  `ticket-worker` subagent pinned to Sonnet 5.5 in its own worktree plus its
  playbook skill, and a shared `.claude/settings.json` that denies pushes to
  `main`/`dev`, force-pushes, `gh pr merge` and PR approvals.
- GitHub CI (gofmt, vet, backend tests, frontend build) on PRs into `dev` and
  `main`, a check that only `dev` may target `main`, plus PR and ticket
  templates. `make check` runs the same gate locally.
- Roadmap moved from `README.md` to its own `ROADMAP.md`, with a new
  "Phase 3": single lobby QR code with cookie-based player
  identity and code recovery, mission presets, elimination notifications
  (who/how), dynamic targets, selfie uploads with S3-compatible storage
  (RustFS) deleted at game end, and `make dev` / `make reset`. The
  accept/decline elimination flow and target-only kills already existed.
- Host ports for `mongodb`, `backend`, and `frontend` in `compose.yaml` are
  now overridable via `MONGODB_PORT`, `BACKEND_PORT`, and `FRONTEND_PORT` in
  a root `.env` file (see `.env.example`). Previously the only way to work
  around a local port conflict was editing `compose.yaml` directly, which is
  how the `MONGODB_URI` bug above was introduced. `docker compose` loads a
  root `.env` automatically, so no extra tooling is needed.
- Root `Makefile` wrapping the Docker Compose and native dev commands
  already documented in the project, backend, and frontend READMEs
  (`make up`, `make down`, `make backend-test`, `make frontend-dev`, etc.),
  so contributors don't need to remember or look up the underlying commands.
- `CLAUDE.md` with project context for AI coding assistants.
- `.claude/` is now tracked so Claude Code skills (e.g. `.claude/skills/grill-me/`)
  are shared across the team, instead of living only in each developer's
  home directory. `.claude/worktrees/` (per-session worktrees) and
  `.claude/settings.local.json` (per-user overrides) stay gitignored.

### Why two `.env.example` files?

`.env.example` (repo root) configures `docker compose` itself — only the
three host port overrides above. `backend/.env.example` documents
environment variables for running the Go binary directly on the host
(`go run ./cmd/api`), bypassing Docker. The two are not redundant: the
root file is consumed by Compose before any container starts, while the
backend file's values (e.g. `MONGODB_URI=mongodb://localhost:27017`) only
make sense for a process running outside the Compose network, and differ
from the values Compose injects into the `backend` container
(`mongodb://mongodb:27017`).
