import { test, expect } from "@playwright/test";

// #178: Russian roulette in the settings and on players' phones. Everything is
// stubbed (API, MQTT), so this needs only the frontend being served.

const TOPIC = "games/g1/players/p0/updates";

async function stubBroker(page, sockets) {
  await page.routeWebSocket("**/api/mqtt", (ws) => {
    sockets.push(ws);
    ws.onMessage((message) => {
      const b = Buffer.from(message);
      const type = b[0] >> 4;
      if (type === 1) ws.send(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      else if (type === 8) ws.send(Buffer.from([0x90, 0x03, b[2], b[3], 0x01]));
      else if (type === 12) ws.send(Buffer.from([0xd0, 0x00]));
    });
  });
}

const participants = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `Player ${i}`, firstName: "Player", lastName: `${i}`, status: "active" }));
const round = { number: 2, endsAt: "2099-01-01T00:00:00Z", remainingSeconds: 600 };

// A hunting player's view, changed by over.
function playerGame(over = {}, me = {}) {
  return {
    id: "g1", name: "Mock game", description: "", invitationCode: "ABCD", status: "active", revision: 1, createdAt: "2026-12-10T10:00:00Z",
    joinedCount: 4, invitedCount: 4, participantCount: 4, participants, eliminations: [], winner: null,
    timerMinutes: null, endsAt: null, remainingSeconds: null, endReason: null, boardDark: false, round,
    me: { id: "p0", name: "Player 0", firstName: "Player", lastName: "0", joinedAt: "2026-12-10T10:00:00Z", included: true, status: "active",
      mission: "Hand them a spoon", victim: { id: "p1", name: "Player 1", firstName: "Player", lastName: "1" }, ...me },
    ...over,
  };
}

async function openPlayer(page, initial) {
  const state = { game: initial, sockets: [] };
  await page.addInitScript(() => {
    window.__vibrations = [];
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: (p) => (window.__vibrations.push(p), true) });
  });
  await stubBroker(page, state.sockets);
  await page.route("**/api/games/g1**", (route) => route.fulfill({ json: state.game }));
  await page.addInitScript((topic) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([{
    token: "t", expiresAt: "2099-01-01T00:00:00Z", role: "player", clientPrefix: "c", topic,
    game: { id: "g1", name: "Mock game", invitationCode: "ABCD", status: "active", revision: 0, me: { id: "p0" } },
  }])), TOPIC);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/#/player/g1");
  await expect(page.getByText("Live updates connected", { exact: true })).toBeVisible();
  state.update = async (game) => {
    state.game = { ...game, revision: state.game.revision + 1 };
    const topic = Buffer.from(TOPIC);
    const body = Buffer.from(JSON.stringify({ gameId: "g1", type: "game.updated" }));
    const packet = Buffer.concat([Buffer.from([0x30, 2 + topic.length + body.length, 0, topic.length]), topic, body]);
    for (const ws of state.sockets) ws.send(packet);
  };
  state.vibrations = () => page.evaluate(() => window.__vibrations);
  return state;
}

const shot = (outcome) => ({ dueAt: "2026-12-13T12:00:12Z", outcome });

test("a game without roulette shows nothing new", async ({ page }) => {
  await openPlayer(page, playerGame());
  await expect(page.getByRole("heading", { name: "Your victim" })).toBeVisible();
  await expect(page.getByTestId("roulette-warning")).toHaveCount(0);
  await expect(page.getByTestId("roulette-status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm elimination report" })).toBeEnabled();
});

test("during the round: a kill is needed, then the player is safe", async ({ page }) => {
  const state = await openPlayer(page, playerGame({}, { rouletteSafe: false }));
  await expect(page.getByTestId("roulette-warning")).toHaveText("You need a kill this round to stay out of the Russian roulette.");
  await state.update(playerGame({}, { rouletteSafe: true }));
  await expect(page.getByTestId("roulette-warning")).toHaveText("You are safe from the Russian roulette this round.");
});

test("participant: in the roulette, reporting paused, then Click arrives live with a short buzz", async ({ page }) => {
  const paused = { huntPaused: true, round: null };
  const state = await openPlayer(page, playerGame(paused, { roulette: shot("pending") }));
  const status = page.getByTestId("roulette-status");
  await expect(status.getByRole("heading")).toHaveText("You are in the roulette…");
  await expect(status.getByRole("status")).toHaveAttribute("aria-live", "assertive");
  await expect(page.getByText(/Click|BANG/)).toHaveCount(0); // never early
  await expect(page.getByRole("button", { name: "Confirm elimination report" })).toBeDisabled();
  await expect(page.getByTestId("report-paused")).toBeVisible();
  await expect(page.getByTestId("roulette-warning")).toHaveCount(0);
  expect(await state.vibrations()).toEqual([]);

  await state.update(playerGame(paused, { roulette: shot("click") }));
  await expect(status.getByRole("heading")).toHaveText("Click. You survived.");
  expect(await state.vibrations()).toEqual([80]);

  // The show is over: the hunt is back.
  await state.update(playerGame({}, { rouletteSafe: false }));
  await expect(page.getByTestId("roulette-status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm elimination report" })).toBeEnabled();
});

test("participant: BANG, and the elimination notice names the roulette, not a killer", async ({ page }) => {
  const paused = { huntPaused: true, round: null };
  const state = await openPlayer(page, playerGame(paused, { roulette: shot("pending") }));
  await state.update(playerGame(paused, {
    roulette: shot("bang"), status: "eliminated", eliminatedAt: "2026-12-13T12:00:12Z", eliminatedBy: "roulette", victim: undefined, mission: undefined,
  }));
  await expect(page.getByTestId("roulette-status").getByRole("heading")).toHaveText("BANG. You are out.");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Russian roulette eliminated you.");
  const notice = page.getByRole("region", { name: "Elimination notice" });
  await expect(notice).toContainText("Russian roulette got you");
  expect(await state.vibrations()).toEqual([[400, 120, 400]]);
});

test("a reload that finds the result already there does not buzz again", async ({ page }) => {
  const state = await openPlayer(page, playerGame({ huntPaused: true, round: null }, { roulette: shot("click") }));
  await expect(page.getByTestId("roulette-status").getByRole("heading")).toHaveText("Click. You survived.");
  expect(await state.vibrations()).toEqual([]);
});

test("bystander: the hunt is paused, and nothing about anybody's shot", async ({ page }) => {
  await openPlayer(page, playerGame({ huntPaused: true, round: null }));
  const status = page.getByTestId("roulette-status");
  await expect(status.getByRole("heading")).toHaveText("The hunt is paused");
  await expect(page.getByText(/Click|BANG|You are in the roulette/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm elimination report" })).toBeDisabled();
});

// ---- Organizer settings ----

async function openOrganizer(page, game) {
  const state = { calls: [], game };
  await stubBroker(page, []);
  await page.route("**/api/games/g1**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace("/api/games/g1", "");
    if (req.method() === "GET") return route.fulfill({ json: state.game });
    state.calls.push({ path, body: req.postDataJSON() });
    if (path === "/start") state.game = { ...state.game, status: "active" };
    return route.fulfill({ json: { status: "ok" } });
  });
  await page.addInitScript(() => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([{
    token: "t", expiresAt: "2099-01-01T00:00:00Z", role: "organizer", clientPrefix: "c", topic: "games/g1/organizer/updates",
    game: { id: "g1", name: "Mock game", invitationCode: "ABCD", status: "lobby", revision: 0 },
  }])));
  await page.goto("/#/organizer/g1");
  return state;
}

const roster = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `Player ${i}`, firstName: "Player", lastName: `${i}`, joinedAt: "2026-12-10T10:00:00Z", included: true, status: "active" }));
const organizerGame = (over) => ({
  id: "g1", name: "Mock game", description: "", invitationCode: "ABCD", status: "lobby", revision: 1, createdAt: "2026-12-10T10:00:00Z",
  joinedCount: 4, invitedCount: 4, participantCount: 4, players: roster, missions: [{ id: "m", text: "Task", enabled: true }],
  mode: "individual", targetMode: "circle", blackout: { aliveThreshold: null, style: "counts", dark: false },
  rounds: { minutes: null, reshuffleTargets: false, reshuffleMissions: false, roulette: false }, round: null, winner: null, ...over,
});

test("start modal: Russian roulette is a round setting, off by default", async ({ page }) => {
  const state = await openOrganizer(page, organizerGame());
  await page.getByRole("button", { name: /^Start game/ }).click();
  const modal = page.getByRole("dialog", { name: "Start game" });
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await modal.getByText("Game options").click();
  await modal.getByLabel("Play in rounds").check();
  const roulette = modal.getByLabel("Russian roulette");
  await expect(roulette).not.toBeChecked();
  await expect(modal).toContainText("1 in 6 chance of dying");
  await roulette.check();
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  await expect(modal).toHaveCount(0);
  expect(state.calls).toEqual([
    { path: "/rounds", body: { minutes: 20, reshuffleTargets: true, reshuffleMissions: false, roulette: true } },
    { path: "/start", body: null },
  ]);
});

test("organizer: switch roulette off mid-game; during a show the panel says the hunt is paused", async ({ page }) => {
  const rounds = { minutes: 10, reshuffleTargets: true, reshuffleMissions: false, roulette: true };
  const state = await openOrganizer(page, organizerGame({ status: "active", rounds, round }));
  const panel = page.getByRole("region", { name: "Rounds", exact: true });
  await panel.getByText("Round settings").click();
  await expect(panel.getByLabel("Russian roulette")).toBeChecked();
  await panel.getByLabel("Russian roulette").uncheck();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.calls.length).toBe(1);
  expect(state.calls[0]).toEqual({ path: "/rounds", body: { ...rounds, roulette: false } });

  // A show is on: the clock is off, but rounds are not.
  state.game = organizerGame({ status: "active", rounds, round: null, huntPaused: true });
  await page.reload();
  const again = page.getByRole("region", { name: "Rounds", exact: true });
  await expect(again.getByRole("heading", { name: "Russian roulette is on" })).toBeVisible();
  await expect(again).toContainText("The next round starts when the roulette is over.");
  await again.getByText("Round settings").click();
  await expect(again.getByRole("button", { name: "Turn on rounds" })).toHaveCount(0);
});
