import { test, expect } from "@playwright/test";
import { boardMoments } from "../src/boardMotion.js";

// #173: the dark live board. Everything is stubbed (API, MQTT), so this needs
// only the frontend being served.

const players = (n, out = []) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, number: i + 1, name: `Player ${i}`, status: out.includes(i) ? "eliminated" : "active" }));
const lit = (list, over = {}) => ({
  gameId: "g1", name: "Mock game", status: "active", dark: null, timer: null, players: list,
  activeCount: list.filter((p) => p.status === "active").length, ...over,
});
const counts = (activeCount, outCount, over = {}) => ({
  gameId: "g1", name: "Mock game", status: "active", dark: "counts", timer: null, players: [], activeCount, outCount, ...over,
});
const black = (over = {}) => ({ gameId: "g1", name: "Mock game", status: "active", dark: "black", timer: null, players: [], ...over });
const recap = {
  summary: { durationSeconds: 60, participants: 4, eliminations: 3, withdrawals: 0, survivors: 1, reason: "survival" },
  leaderboard: [], timeline: [], awards: [], winners: [{ kind: "player", id: "p0", name: "Player 0" }],
};

// ---- Pure logic ----

test("boardMoments: going dark and lighting up never eliminate anybody", () => {
  const kinds = (a, b) => boardMoments(a, b).map((m) => m.kind);
  const start = lit(players(4));
  expect(kinds(null, black())).toEqual([]); // first load
  expect(kinds(start, lit(players(4, [1])))).toEqual(["eliminated"]);
  expect(kinds(start, counts(3, 1))).toEqual(["lights-out"]);
  expect(boardMoments(start, black())[0].board).toBe(start);
  expect(kinds(lit([], { status: "lobby" }), black())).toEqual([]); // dark from the start
  expect(kinds(counts(3, 1), lit(players(4, [1, 2])))).toEqual([]); // lit by hand
  expect(kinds(counts(3, 1), counts(2, 2))).toEqual(["dark-out"]);
  expect(boardMoments(counts(3, 1), counts(2, 2))[0].id).toBe("dark-out"); // anonymous
  expect(kinds(counts(3, 1), counts(3, 1))).toEqual([]);
  expect(kinds(counts(3, 1), black())).toEqual([]); // style changed
  expect(kinds(black(), counts(2, 2))).toEqual([]);
  expect(kinds(black(), black())).toEqual([]);
  expect(kinds(black(), lit(players(4, [1, 2, 3]), { status: "ended" }))).toEqual(["finale"]);
});

test("the lights-out sound schedules short, valid audio", async () => {
  const { synth } = await import("../src/boardSound.js");
  const stops = [];
  const param = () => ({
    setValueAtTime(v, t) { expect(Number.isFinite(v) && t >= 1).toBe(true); },
    exponentialRampToValueAtTime(v, t) { expect(v > 0 && t >= 1).toBe(true); },
  });
  synth.lightsOut({
    currentTime: 1, destination: {},
    createGain: () => ({ gain: param(), connect() {} }),
    createOscillator: () => ({ frequency: param(), connect() {}, start() {}, stop: (t) => stops.push(t) }),
  });
  expect(stops.length).toBeGreaterThan(0);
  expect(Math.max(...stops)).toBeLessThan(3);
});

// ---- The board ----

// A minimal MQTT broker, so the page's real client connects and subscribes.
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

async function openBoard(page, initial) {
  const board = { data: initial, sockets: [] };
  await page.addInitScript(() => {
    window.__cues = [];
    window.__moments = [];
    window.addEventListener("board:sound", (e) => window.__cues.push(e.detail));
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('.tile[class*="moment-"]')) window.__moments.push(el.className);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  });
  await page.route("**/api/board/**", (route) =>
    route.fulfill({ json: route.request().url().endsWith("/recap") ? recap : board.data }));
  await stubBroker(page, board.sockets);
  board.update = (data) => {
    board.data = data;
    const topic = Buffer.from("boards/g1/updates");
    const body = Buffer.from(JSON.stringify({ gameId: "g1", type: "board.updated" }));
    const packet = Buffer.concat([Buffer.from([0x30, 2 + topic.length + body.length, 0, topic.length]), topic, body]);
    for (const ws of board.sockets) ws.send(packet);
  };
  board.cues = () => page.evaluate(() => window.__cues);
  board.moments = () => page.evaluate(() => window.__moments);
  await page.goto("/#/board/g1");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  return board;
}

test("numbers only: lights out, anonymous gong, then the normal finale and recap", async ({ page }) => {
  const board = await openBoard(page, lit(players(4)));
  await expect(page.locator(".tile")).toHaveCount(4);
  board.update(counts(3, 1));
  // The moment plays over the last lit board, with everyone as they were.
  await expect(page.getByText("Lights out")).toBeVisible();
  await expect(page.locator('.tile[data-status="active"]')).toHaveCount(4);
  // Then no names or photos: only the numbers.
  await expect(page.getByTestId("dark-alive")).toHaveText("3", { timeout: 6000 });
  await expect(page.getByTestId("dark-out")).toHaveText("1");
  await expect(page.locator(".tile")).toHaveCount(0);
  await expect(page.getByText(/Player \d/)).toHaveCount(0);
  await expect(page.getByTestId("board-active")).toHaveCount(0);

  board.update(counts(2, 2));
  await expect(page.getByTestId("dark-alive")).toHaveText("2");
  await expect.poll(async () => (await board.cues()).map((c) => c.kind)).toEqual(["lightsOut", "elimination"]);
  expect((await board.cues())[1]).not.toHaveProperty("id");
  expect(await board.moments()).toEqual([]);

  board.update(lit(players(4, [1, 2, 3]), { status: "ended" }));
  await expect.poll(async () => (await board.cues()).at(-1).kind).toBe("winner");
  await expect(page.getByText("Game over").first()).toBeVisible({ timeout: 8000 });
  await expect(page.locator(".board-recap")).toBeVisible();
  expect((await board.moments()).filter((c) => /moment-(eliminated|withdrawn)/.test(c))).toEqual([]);
});

test("completely dark: eyes and a clock, no numbers, silent, and lit again without replays", async ({ page }) => {
  const board = await openBoard(page, black());
  // First load is dark at once: no moment.
  await expect(page.getByRole("main", { name: "Dark board" })).toBeVisible();
  await expect(page.getByText("Lights out")).toHaveCount(0);
  await expect(page.locator(".dark-pair")).toHaveCount(7);
  await expect(page.getByTestId("board-clock")).toHaveText(/\d{1,2}:\d{2}/); // no time limit: time of day
  await expect(page.getByText(/alive|survivors|active/i)).toHaveCount(0);

  // With a time limit: the countdown.
  board.update(black({ timer: { minutes: 60, endsAt: "2030-01-01T00:00:00Z", remainingSeconds: 600, endReason: null } }));
  await expect(page.getByTestId("board-countdown")).toHaveText(/^00:(10:00|09:5\d)$/);

  board.update(lit(players(5, [1, 2])));
  await expect(page.locator(".tile")).toHaveCount(5);
  expect(await board.moments()).toEqual([]);
  expect(await board.cues()).toEqual([]);
});

test("the eyes stay a fixed number of elements, and stand still with reduced motion", async ({ page }) => {
  await openBoard(page, black());
  // Run through many cycles at once: pairs move, nothing is added.
  const size = () => page.evaluate(() => document.querySelectorAll(".board *").length);
  const before = await size();
  const where = () => page.evaluate(() => [...document.querySelectorAll(".dark-pair")].map((el) => el.style.left + el.style.top).join());
  const first = await where();
  await page.evaluate(() => document.getAnimations().forEach((a) => { a.playbackRate = 40; }));
  await expect.poll(where).not.toBe(first);
  await page.waitForTimeout(1500);
  expect(await size()).toBe(before);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(page.locator(".dark-pair").first()).toBeVisible();
});

test("a dark board fits a phone and a TV without scrolling sideways", async ({ page }) => {
  await openBoard(page, counts(12, 30, { timer: { minutes: 60, endsAt: "2030-01-01T00:00:00Z", remainingSeconds: 600, endReason: null } }));
  for (const size of [{ width: 360, height: 740 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    for (const id of ["dark-alive", "dark-out"]) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // The numbers are the point: centred under an ordinary header, not squeezed by it.
    const box = await page.locator(".dark-numbers").boundingBox();
    expect(Math.abs(box.x + box.width / 2 - size.width / 2)).toBeLessThan(4);
    expect((await page.locator(".board-header").boundingBox()).height).toBeLessThan(size.height * 0.3);
  }
});

// ---- The organizer ----

async function openOrganizer(page, over = {}) {
  const roster = Array.from({ length: 5 }, (_, i) => ({
    id: `p${i}`, name: `Player ${i}`, firstName: "Player", lastName: `${i}`, joinedAt: "2026-12-10T10:00:00Z", included: true, status: "active",
  }));
  const state = {
    calls: [], fail: null,
    game: {
      id: "g1", name: "Mock game", description: "", invitationCode: "ABCD", status: "lobby", revision: 1, createdAt: "2026-12-10T10:00:00Z",
      joinedCount: 5, invitedCount: 5, participantCount: 5, players: roster, missions: [{ id: "m", text: "Task", enabled: true }],
      mode: "individual", blackout: { aliveThreshold: null, style: "counts", dark: false }, winner: null, ...over,
    },
  };
  await stubBroker(page, []);
  await page.route("**/api/games/g1**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace("/api/games/g1", "");
    if (req.method() === "GET") return route.fulfill({ json: state.game });
    state.calls.push({ path, body: req.postDataJSON() });
    if (state.fail === path) return route.fulfill({ status: 400, json: { error: "Nope" } });
    const body = req.postDataJSON();
    if (path === "/blackout") state.game.blackout = { ...state.game.blackout, ...body };
    if (path === "/blackout/state") state.game.blackout = { ...state.game.blackout, dark: body.dark };
    if (path === "/start") state.game.status = "active";
    state.game.revision++;
    return route.fulfill({ json: { status: "ok" } });
  });
  await page.addInitScript(() => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([{
    token: "t", expiresAt: "2099-01-01T00:00:00Z", role: "organizer", clientPrefix: "c", topic: "games/g1/organizer/updates",
    game: { id: "g1", name: "Mock game", invitationCode: "ABCD", status: "lobby", revision: 0 },
  }])));
  await page.goto("/#/organizer/g1");
  return state;
}

test("start modal: options are collapsed, saved before the start, and a failed save does not start", async ({ page }) => {
  const state = await openOrganizer(page);
  await page.getByRole("button", { name: /^Start game/ }).click();
  const modal = page.getByRole("dialog", { name: "Start game" });
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  const toggle = modal.getByLabel("Darken the live board near the end");
  await expect(toggle).toBeHidden();
  await modal.getByText("Game options").click();
  await toggle.check();
  const threshold = modal.getByLabel("When this many players are left");
  await expect(threshold).toHaveValue("3"); // half of five, rounded up
  const start = modal.getByRole("button", { name: "Start", exact: true });
  await threshold.fill("1");
  await expect(start).toBeDisabled();
  await threshold.fill("5");
  await expect(modal.getByText("the board goes dark right away")).toBeVisible();
  await threshold.fill("4");
  await modal.getByLabel("Completely dark").check();

  state.fail = "/blackout";
  await start.click();
  await expect(modal.getByRole("alert")).toBeVisible();
  expect(state.calls.map((c) => c.path)).toEqual(["/blackout"]);

  state.fail = null;
  await start.click();
  await expect(modal).toHaveCount(0);
  expect(state.calls.slice(1)).toEqual([
    { path: "/blackout", body: { aliveThreshold: 4, style: "black" } },
    { path: "/start", body: null },
  ]);
});

test("start modal: untouched options send nothing", async ({ page }) => {
  const state = await openOrganizer(page);
  await page.getByRole("button", { name: /^Start game/ }).click();
  const modal = page.getByRole("dialog", { name: "Start game" });
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  await expect(modal).toHaveCount(0);
  expect(state.calls.map((c) => c.path)).toEqual(["/start"]);
});

test("organizer darkens, lights and changes the settings during the game", async ({ page }) => {
  const state = await openOrganizer(page, { status: "active", blackout: { aliveThreshold: 3, style: "counts", dark: false } });
  const panel = page.getByRole("region", { name: "Live board" });
  await expect(panel).toContainText("Set to go dark at 3 players left (5 now)");
  await panel.getByRole("button", { name: "Darken board" }).click();
  await expect(panel.getByRole("heading", { name: "The live board is dark" })).toBeVisible();
  await panel.getByRole("button", { name: "Light board" }).click();
  await expect(panel.getByRole("heading", { name: "The live board is lit" })).toBeVisible();

  await panel.getByText("Dark board settings").click();
  const save = panel.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await panel.getByLabel("When this many players are left").fill("2");
  await panel.getByLabel("Completely dark").check();
  await save.click();
  await expect(panel).toContainText("Set to go dark at 2 players left");
  expect(state.calls).toEqual([
    { path: "/blackout/state", body: { dark: true } },
    { path: "/blackout/state", body: { dark: false } },
    { path: "/blackout", body: { aliveThreshold: 2, style: "black" } },
  ]);
});

// #174, here for the stubbed organizer: the other choice under Game options.
test("start modal: random targets are saved before the start", async ({ page }) => {
  const state = await openOrganizer(page);
  await page.getByRole("button", { name: /^Start game/ }).click();
  const modal = page.getByRole("dialog", { name: "Start game" });
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await modal.getByText("Game options").click();
  await expect(modal.getByLabel(/^Circle/)).toBeChecked();
  await modal.getByLabel(/^Random/).check();
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  await expect(modal).toHaveCount(0);
  expect(state.calls).toEqual([
    { path: "/settings", body: { targetMode: "random" } },
    { path: "/start", body: null },
  ]);
});
