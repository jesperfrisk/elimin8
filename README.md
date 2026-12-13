# Elimin8 🎯

**Trust no one. Complete your mission. Be the last one standing.**

Elimin8 is a real-life social elimination game where every player is both a hunter and a target.

Each player receives a secret victim and a mission. To eliminate their victim, they must trick them into completing a specific action, such as shaking hands, saying a particular phrase, or accepting an object.

When a player is eliminated, their killer inherits their victim's target and mission. In team games, teammates can never be assigned to eliminate each other.

Elimin8 manages secret assignments, teams, eliminations, withdrawals, timers, and game progression while keeping sensitive game information hidden.

## Run Locally

Install Docker with Docker Compose v2 and start Docker Desktop (using Linux containers on Windows). Make targets also require GNU Make and Bash; on Windows, use a shell with those tools and access to your Docker engine, such as WSL with Docker Desktop integration. From the repository root:

```sh
cp .env.example .env   # first time only: fill in the empty credentials
make dev
```

`make dev` runs `make up` (a host-port preflight, then `docker compose up --build --wait`), checks API readiness, creates or reuses the individual/team example lobbies through the real HTTP API, and prints their links plus every local stack URL (#96/#97). Go compilation and seeding run in an explicitly invoked development Docker container. See the [Makefile](Makefile) for all shortcuts. Ordinary `make up`, production startup and CI never seed data.

- Frontend: http://localhost:3000
- Backend readiness: http://localhost:8080/api/health/ready
- MongoDB web UI (mongo-express): http://localhost:8081, basic auth `MONGO_UI_USERNAME` / `MONGO_UI_PASSWORD` from `.env`
- RustFS (photo storage) web console: http://localhost:9001/rustfs/console/, log in with `PHOTO_STORAGE_ACCESS_KEY` / `PHOTO_STORAGE_SECRET_KEY` from `.env`
- MongoDB: `mongodb://localhost:27017`, database `elimin8`

Both web UIs are for local development only. They bind to 127.0.0.1 and can read and change all game data and photos. Compose refuses to start while any of the four credentials in `.env` is empty.

The app includes organizer and player pages, code-based game access, MongoDB persistence, and live lobby/game updates over MQTT. Docker handles the Go and Node build tools; no local installation is required.

Compose waits for MongoDB and the API to become healthy before starting dependent services. MongoDB data is stored in a named volume and survives container replacement. The frontend listens on all host interfaces on port 3000; the backend and MongoDB host ports remain bound to localhost.

If any of those host ports already have something else running locally, override `MONGODB_PORT`, `BACKEND_PORT`, `FRONTEND_PORT`, `MONGO_UI_PORT`, `PHOTO_STORAGE_PORT` and/or `PHOTO_STORAGE_CONSOLE_PORT` in `.env`; Compose reads `.env` automatically. This only changes host-side bindings, not the ports services use to talk to each other inside Docker. `make up`, `make dev` and `make e2e-up` check every host port first ([scripts/check-ports.sh](scripts/check-ports.sh), also `make preflight`). If a port is taken by another process or Docker container, or the same port is set twice, they stop before starting anything and name the `.env` variable to change. Ports held by this project's own running containers are fine. The check never edits `.env`.

Devices on the same network can open `http://<your-computer-LAN-IP>:3000`. On Windows, use `ipconfig` to find the IPv4 address of your Wi-Fi or Ethernet adapter. API requests and MQTT connections go through the frontend automatically. If Windows Firewall blocks access, allow inbound TCP port 3000 from `LocalSubnet` on the active network profile. This configuration is for development on a trusted network.

For a lobby QR that phones can open, first open the organizer desk at `http://<your-computer-LAN-IP>:<FRONTEND_PORT>`. Its **Invite players** panel offers one shared QR, join link and lobby code. Invitations use that page's actual origin and configured port: a QR created at `localhost` points phones at themselves. Keep phones on the same network. Share only the public lobby invitation; private recovery and organizer management codes never belong in the QR or link. Clipboard access may be unavailable over a LAN HTTP address; the readable link and lobby code can still be selected and copied manually.

```sh
make logs
make down
```

### Seeded development examples

The examples stay in the lobby with joined players and enabled missions, ready to start. Seeded links use the frontend port actually published by this Compose project, including `.env` overrides. The helper reaches `http://backend:8080` inside the same project network, independently of the backend's host port. `COMPOSE_PROJECT_NAME` selects the project as usual; no `.env` values or existing port choices are rewritten.

Credentials and resumable progress are stored only in the gitignored `.dev-seed.json` in the repository root. The console prints game links and the artifact location, without private codes or tokens. To put the artifact elsewhere, use the same override for both commands:

```sh
make dev SEED_MANIFEST=".local/seed state.json"
make reset SEED_MANIFEST=".local/seed state.json"
```

Keep custom credential artifacts out of version control and outside the backend/frontend Docker build contexts, or exclude their paths in the matching `.dockerignore`. The manifest's parent directory is mounted into the tooling container so progress can be saved atomically; Unix files belong to the invoking user. Repeating `make dev` reuses completed examples and resumes recorded progress without deleting unrelated games or photos. If readiness, configuration or seeding fails, the command fails, preserves progress and leaves the stack running for inspection. Follow the seeder's recovery guidance for an uncertain request rather than deleting the manifest and retrying blindly. Reset also removes the matching `.lock` sidecar, including a stale lock after a killed seed process. After a project reset removes data and the matching manifest, the next `make dev` creates fresh examples.

`make down` (`docker compose down`) stops the stack and preserves all data.

`make reset` is **destructive**: it runs `docker compose down --volumes --remove-orphans` for this project only (the `elimin8` Compose project, or the one named by `COMPOSE_PROJECT_NAME`, e.g. `make reset COMPOSE_PROJECT_NAME=elimin8-e2e`). It deletes the project's containers, network and both data volumes: MongoDB (games, access and recovery-session records) and RustFS (all uploaded photos). It also removes the local seed marker (`.dev-seed.json`, override with `SEED_MANIFEST=`) so a later `make dev` can seed again. It leaves the stack stopped and empty (it neither starts containers nor loads sample games), keeps source and `.env`, never prunes globally or touches other Docker projects, and is safe to repeat. Run it only for this project's local data, never against a shared or remote environment. It needs your `.env` (compose requires the photo storage keys). `make clean` is an alias for `make reset`. `make up` afterwards starts from empty data.

See [backend setup](backend/README.md) and [frontend setup](frontend/README.md) for architecture, configuration, and development commands.

## Available Now: Phase 1 Gameplay

1. Open **Organize** and create a game with a name and optional description. Save the private organizer management code shown once after creation.
2. Share the lobby QR, join link or readable lobby code from **Invite players**. Everyone uses the same public invitation; organizers no longer pre-add players or generate private invitations.
3. Players scan/open the link, or open **Play** and enter the lobby code, then enter a first name and surname (unique together in the game) and press **Join game**. They land straight in the lobby, where their private recovery code appears once in a modal: save it, then tap **I've saved it**. The organizer sees the joined roster update immediately.
4. Add missions to the lobby, one per line, or select built-in **Mission presets** (laugh, high-five, Cheers, selfie) and press **Add selected presets**. Presets are optional and can be mixed with custom entries. Paste as many custom missions as you need; each entry starts enabled. Disable missions to leave them out without deleting them, and re-enable them whenever you like before starting. The mission list belongs only to this game and remains hidden from players. Repeated lines create separate entries.
5. Before starting, choose individual or team mode. In team mode, assign teams manually or randomize them; every joined player needs a team, at least two teams must have joined players, and a team-safe circle must be possible. Players can see their own configured team in the lobby. Optionally set a timer from 1 minute to 7 days; it can be cleared in the lobby and begins at start.
6. Start the game when ready. Only players who joined before the start are included, and mission/team/timer configuration locks. Closing a browser does not undo a join. Included players can return using their recovery codes; new registration closes at start, and unjoined players stored in older lobbies cannot join after the start or appear in the started game's teammate lists (fixed in [#51](https://github.com/jesperfrisk/elimin8/issues/51)).
7. During an active game, confirm an elimination report for your assigned target directly. Their screen receives a live MQTT confirmation request naming you. They can accept or decline; assignments change only on acceptance. Pending requests survive reconnects. Only the two involved players and the organizer can see a report.
8. Acceptance marks the victim eliminated and transfers their target and mission to the killer. Only your currently assigned target can be reported or eliminated; accepting the report preserves the target circle. Eliminated players can still return to the game but cannot report kills. Declined reports leave assignments unchanged, and the killer can submit a new report. One outgoing report per killer and one incoming report per victim can be pending at a time. Reports involving a newly eliminated player or a changed target are cancelled.
9. An active player can select **Withdraw from game**, then **Confirm withdrawal**. Requesting alone does not withdraw them. Confirming transfers their victim and mission to their hunter without awarding a kill. The menu's **Board** tab shows the live board (every player with status); the **Game timer** panel shows the countdown when enabled.
10. The game ends as soon as there is a survival winner: the last active player, or, in team games, the last team with active players and never early because a team holds a majority: while several teams are alive play continues, and when no team-safe circle exists any more hunters may share a victim (fallback targeting). Eliminations and withdrawals both trigger the check. A lone survivor in team mode wins for their team. If the timer expires first, the highest individual/team confirmed-kill score wins; shared top scores tie. **Final results** shows winners and standings only after the end. The organizer can also end a lobby or active game, cancelling pending reports; a manual ending has no final-result standings. Ended games remain available to their organizer and previously admitted players.

Starting requires at least two joined players and one enabled mission. Each participant receives a private, randomly assigned mission and victim. Victims form one shuffled circle: everyone has one victim and one hunter, and nobody targets themselves or a teammate. Every enabled mission entry is used once before any entry is reused; each new round is shuffled again. Disabled entries and unjoined players from older stored lobbies are excluded. Assignments persist when players reconnect. The shared `participants` list in authenticated game views includes IDs, names, status (active, eliminated, or withdrawn), and optional elimination timestamps; other players' assignments stay private. The public board response is narrower: IDs, numbers, names, status and photo URLs only, without timestamps. Privacy checks must cover both responses.

Confirmed kills stay server-side during play, including for organizers. After survival or timer expiry, the server stores final winners and confirmed-kill standings once; game views themselves never include kill totals. After any ending, `GET /api/games/{id}/recap` returns a recap for the organizer and participants: a summary (duration, players, eliminations, withdrawals, declined reports, end reason, tie), leaderboard, elimination timeline and awards. It names who was eliminated or withdrew and when, never who eliminated them. The recap API is implemented; its frontend remains [#42](https://github.com/jesperfrisk/elimin8/issues/42).

The unauthenticated board API and read-only MQTT topic are implemented ([#36](https://github.com/jesperfrisk/elimin8/issues/36)), along with the full-screen `#/board/<gameId>` page ([#39](https://github.com/jesperfrisk/elimin8/issues/39)). Organizers and joined players can open or copy the board link from their game view. Unauthenticated recap access is part of #42. Organizer dispute resolution, manual victim selection, pause/resume and a timer confirmation grace period remain future work. The rules below distinguish those planned features from current behavior.

Player and organizer codes authenticate access across devices. Private codes are shown only when generated; an organizer can reset a lost player code, invalidating that player's previous code and access credentials. Browser tabs remember temporary access for up to 12 hours, without saving private codes. A player's browser also remembers each game for 30 days with an HttpOnly cookie, so after a browser restart the same player is signed back in without a code, and an open game renews its short-lived access on its own; clearing cookies, signing out or a code reset by the organizer brings up a code-recovery form that returns the same player. Organizer access stays in the tab. Keep the organizer management code: account recovery is not implemented.

Lobby and lifecycle updates use MQTT over same-origin WebSockets, with no frontend polling. The Go API embeds the broker; no extra broker port or service is required. A mutex serializes game mutations inside the API, and atomic MongoDB revision checks protect concurrent joins and starts across instances. See the backend README for realtime deployment constraints.

See the [Phase 1 verification checklist](ROADMAP.md#phase-1-implementation-and-verification) for merged code and test evidence. Fixes for stale reports ([#49](https://github.com/jesperfrisk/elimin8/issues/49)), credential revocation during writes ([#50](https://github.com/jesperfrisk/elimin8/issues/50)), and excluded invitees in team lists (#51) are merged. [#35](https://github.com/jesperfrisk/elimin8/issues/35) remains open for an affected stale Docker runtime and identifying its build revision; rebuild with `make up` after source changes while preserving data. [#52](https://github.com/jesperfrisk/elimin8/issues/52) is resolved by [PR #66](https://github.com/jesperfrisk/elimin8/pull/66): normal login limits use client addresses from configured trusted proxies, plus a bounded aggregate limit. The separate browser-test allowance from [#45](https://github.com/jesperfrisk/elimin8/issues/45) remains test-only. See the [backend configuration](backend/README.md) for proxy trust settings and the outstanding deployed-stack verification.

## 🎮 How It Works

### 1. Create a Game

An organizer creates a game and invites participants using a link or game code.

The organizer can configure:

- Game name and description
- Individual or team mode
- Manual or randomized teams
- Randomized victim assignments (manual assignment is planned)
- Available missions
- Optional game duration
- Game rules and settings

### 2. Join the Game

Players join the lobby using an invitation link or game code.

Secret assignments are not revealed until the game starts.
Configured own-team names and teammates are already visible in the lobby;
revealing teams only at start would be a separate behavior change.

### 3. Start the Game

When the organizer starts the game, each player privately receives:

- **Their victim:** The player they must eliminate.
- **Their mission:** The task they must complete.
- **Their teammates:** The included members of their configured team, already visible during lobby setup. Starting freezes this list to participants; eliminated and withdrawn teammates remain listed.

Players cannot see who is hunting them, who other players are hunting, or which players belong to opposing teams.

If a timer is enabled, the countdown begins when the game starts.

### 4. Complete Your Mission

Players attempt to complete their assigned missions through real-life interactions.

Example missions:

- Get your victim to shake your hand.
- Make your victim say a specific word.
- Convince your victim to give you a high-five.
- Get your victim to take a selfie with you.
- Make your victim hand you an object.

All missions must be safe, voluntary, and appropriate for the participants.

### 5. Confirm an Elimination

Both the killer and victim must confirm an elimination in the app.

1. The killer reports a successful elimination.
2. The victim receives a confirmation request.
3. The victim confirms the elimination.
4. Once both have confirmed, the victim is marked as eliminated.
5. The killer inherits the victim's target and mission.
6. Assignments are updated automatically.
7. The live board updates without revealing the killer's identity.

The organizer can view elimination reports. Organizer dispute resolution is planned.

### 6. Inherit a Victim

When Alice eliminates Bob, Alice inherits Bob's victim and mission.

Example:

Before:

- Alice → Bob
- Bob → Charlie
- Charlie → Diana
- Diana → Alice

After Alice eliminates Bob:

- Alice → Charlie
- Charlie → Diana
- Diana → Alice

In team games, the system must ensure that no player inherits a teammate as their victim.

If necessary, assignments are rearranged automatically.

### 7. Leave a Game

Players can voluntarily withdraw from an active game.

1. The player selects "Leave Game".
2. The app asks for confirmation.
3. The player confirms their withdrawal.
4. The player is marked as withdrawn.
5. Their hunter inherits their victim and mission.
6. The live board updates.

Withdrawals do not count as kills.

### 8. Live Board

Every active game has a **live board** (the TV page at `#/board/<gameId>`, also
shown in the player menu's Board tab, #148). It displays participant status
without private relationships. The former authenticated Kill Board was removed.

The live board and separate timer panel display:

- Player names
- Player status (Active, Eliminated, or Withdrawn)
- Total number of active players
- Remaining game time, if enabled

Example:

| Player  | Status     |
| ------- | ---------- |
| Alice   | Active     |
| Bob     | Eliminated |
| Charlie | Active     |
| Diana   | Withdrawn  |
| Eve     | Active     |

**The live board must never display:**

- Kill counts
- Team names or team memberships
- Who eliminated whom
- Current victim assignments
- Current missions
- Assignment history
- Individual elimination statistics

The purpose of the live board is to show who remains in the game without exposing relationships between players.

### 9. Win the Game

Elimin8 supports both timed and untimed games.

#### Untimed Games

- **Individual mode:** The last active player wins.
- **Team mode:** The last remaining team wins.

#### Timed Games

The organizer can configure a game duration, such as 30 minutes, 1 hour, 2 hours, or a custom duration.

If a survival winner is determined before the timer expires, the game ends immediately using the normal rules.

If the timer expires first:

- **Individual mode:** The player with the most confirmed kills wins.
- **Team mode:** The team with the highest combined number of confirmed kills wins.

Kill counts remain secret until the game has ended.

Kills earned by eliminated or withdrawn players still count toward the final results.

If multiple players or teams share the highest score, the result is a tie by default.

At expiry, pending reports are cancelled and results are calculated immediately.
A configurable confirmation grace period is planned.

## 👥 Teams

Elimin8 supports both individual and team-based games.

Teams may be assigned manually by the organizer or generated randomly.

Players can privately see their own teammates.

Other team memberships are never publicly displayed during an active game.

### Team Rules

1. Every active player has one victim and one hunter.
2. No player can target themselves.
3. No player can target a teammate.
4. Victim assignments form a single closed loop.
5. Team restrictions apply after eliminations and withdrawals.
6. Assignments must be rearranged when necessary to preserve these restrictions.

If a team gains an unbeatable majority and no team-safe circle exists any more, the game keeps going with fallback targeting: several hunters may share a victim. When someone is eliminated or withdraws, the killer inherits the victim's victim unless that is a teammate; any hunter who needs a new victim gets the living opponent with the fewest hunters (ties: lowest player number). Nobody ever targets a teammate. The game ends only when one team has active players left.

### Random Targets

Instead of the circle, the organizer can choose **random targets** under Game options when starting. Several players can then hunt the same person, and some may not be hunted at all. When a target is eliminated, everyone who was hunting them gets a new random target; the killer also takes over their mission. The rules above about not targeting yourself or a teammate still apply, but the closed loop does not.

## ⏱️ Game Timer

The game timer is optional.

When enabled:

1. The timer starts when the game begins.
2. All players can see the remaining time.
3. A survival victory ends the game immediately.
4. If time expires first, pending eliminations are cancelled.
5. The system calculates the winner using secret kill counts.
6. The final result is announced.

Pause/resume and a finalization grace period are planned; the current timer runs
continuously from its server-recorded deadline.

The server is responsible for maintaining the authoritative timer.

## 🔒 Privacy and Information Visibility

Secrecy is a core mechanic of Elimin8.

The application must enforce different visibility levels for game information.

| Information               | Player | Organizer | Board link viewer |
| ------------------------- | ------ | --------- | ----------------- |
| Own victim                | After start, while active | All active assignments | No |
| Own mission               | After start, while active | All active assignments | No |
| Own teammates             | From lobby configuration | All configured teams | No |
| Other players' victims    | No     | Yes       | No                |
| Other players' missions   | No     | Yes       | No                |
| Opposing team memberships | No     | Yes       | No                |
| Public player statuses    | Yes    | Yes       | Yes               |
| Kill counts during game   | No     | No        | No                |
| Elimination report relationships | Involved reports only | All reports | No |
| Remaining time            | Yes    | Yes       | Yes               |

A *board link viewer* is anyone who opens the public board link
(`#/board/<gameId>`), the full-screen live board for a TV or phone; organizers
and joined players can copy the link from their game view. They need no account.
The implemented API contract is
`GET /api/board/{gameId}` plus `boards/{gameId}/updates`: game ID/name/status,
player IDs/names/display numbers/status, active count and timer only. It contains
no photos, assignments, teams, reports, scores or recap. The board UI shows
names, status, the active count and timer; display numbers remain in the API
but are not shown on tiles. Photo display is #41, and public post-game recap
is #42.

This table describes current permissions during play. Organizer access does not
grant in-game kill totals; any proposed permission expansion needs a separate
decision. Post-game scores are available to organizers and players through the
authenticated result/recap APIs, never through the live board payload.

Anyone holding the game id can read the public live board.
Its timestamp-free projection does not replace privacy checks on the broader
game view, whose shared participant entries also include elimination timestamps.

### Privacy Requirements

- Kill counts must be stored privately on the server.
- Team memberships must not be exposed through public APIs.
- Active victim assignments must never be included in public game responses.
- Elimination notifications must not reveal the killer's identity to uninvolved players.
- Public activity feeds must not expose elimination relationships.
- Players must only be able to access their own assignments and team information.
- Organizers may access private game information for administration and dispute resolution.
- Final results may reveal winners and scores after the game ends.

## ✨ Features

### Game Management

- Create and manage games
- Invite players with links or game codes
- Configure individual or team games
- Assign teams manually or randomly
- Configure missions and victim assignments
- Enable optional game timers
- Start and end games (pause/resume is planned)
- View reports (dispute resolution is planned)

### Secret Assignments

- Generate valid circular target assignments
- Prevent teammates from targeting one another
- Reveal assignments privately when the game starts
- Automatically transfer victims and missions
- Preserve assignment secrecy

### Eliminations and Withdrawals

- Require confirmation from both killer and victim
- View involved reports; organizer dispute resolution is planned
- Automatically update assignments
- Support confirmed voluntary withdrawals
- Maintain private elimination history
- Track confirmed kills internally

### Live Board

- Display active players
- Display eliminated players
- Display withdrawn players
- Show remaining active player count
- Show remaining game time
- Never expose teams, kill counts, or killer identities

### Victory Detection

- Detect individual survival winners
- Detect team survival winners
- Support timed games
- Calculate private individual and team scores
- Handle tied results

## 🗺️ Roadmap

Planned and completed work is tracked in [ROADMAP.md](ROADMAP.md).

## 🤝 Contributing

Contributions, bug reports, and feature suggestions are welcome.

Contribution guidelines will be added as the project develops.

## 📄 License

License to be determined.

---

**Elimin8**: Everyone is a target. Nobody is safe. Only one remains.
