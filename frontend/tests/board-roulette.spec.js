import { test, expect } from "@playwright/test";
import { boardMoments, newBangs } from "../src/boardMotion.js";
import { currentShot, showData, showPhaseEnd, startShow } from "../src/rouletteShow.js";

// #180: the Russian roulette show on the live board. Everything is stubbed (API,
// MQTT), so this needs only the frontend being served. Reduced motion keeps the
// scene's phases short (intro 2 s, aim 0.4 s, click and bang 0.6 s).

const iso = (ms) => new Date(ms).toISOString();
const person = (i) => ({ id: `p${i}`, name: `Player ${i}` });

// A show that started `ago` ms before now, with one shot per participant index.
function show(participants, { ago = 0, outcomes = [], id = "round-1", dark = false } = {}) {
  const start = Date.now() - ago;
  return {
    id, startsAt: iso(start), serverNow: iso(Date.now()), introSeconds: 8, secondsPerShot: 4, total: participants.length,
    shots: participants.map((p, i) => ({
      index: i, dueAt: iso(start + (12 + 4 * i) * 1000), outcome: outcomes[i] || "pending", player: dark ? null : person(p),
    })),
  };
}
const players = (out = []) => [0, 1, 2, 3].map((i) => ({ id: `p${i}`, number: i + 1, name: `Player ${i}`, status: out.includes(i) ? "eliminated" : "active" }));
const lit = (roulette, over = {}) => {
  const list = over.players || players();
  return { gameId: "g1", name: "Mock game", status: "active", dark: null, timer: null, round: null, roulette, activeCount: list.filter((p) => p.status === "active").length, players: list, ...over };
};
const darkBoard = (roulette, activeCount, over = {}) => ({
  gameId: "g1", name: "Mock game", status: "active", dark: "counts", timer: null, round: null, roulette, players: [], activeCount, outCount: 4 - activeCount, ...over,
});
const recap = {
  summary: { durationSeconds: 60, participants: 4, eliminations: 0, withdrawals: 0, survivors: 1, reason: "survival" },
  leaderboard: [], timeline: [], awards: [], winners: [{ kind: "player", id: "p0", name: "Player 0" }],
};

// ---- Pure logic ----

test("a roulette hit replaces the elimination moment, lit and dark", () => {
  const before = show([1, 2]);
  const after = show([1, 2], { outcomes: ["bang"] });
  expect([...newBangs(before, after).ids]).toEqual(["p1"]);
  expect(newBangs(after, after).count).toBe(0);
  // Lit: p1 is out without a gong; p3 withdrawing at the same time still gets its moment.
  const next = lit(after, { players: players([1]).map((p) => (p.id === "p3" ? { ...p, status: "withdrawn" } : p)) });
  expect(boardMoments(lit(before), next).map((m) => m.id)).toEqual(["p3"]);
  // Dark: the alive count drops by the hit only, so no anonymous moment.
  expect(boardMoments(darkBoard(show([1, 2], { dark: true }), 4), darkBoard(show([1, 2], { dark: true, outcomes: ["bang"] }), 3))).toEqual([]);
  expect(boardMoments(darkBoard(show([1, 2], { dark: true }), 4), darkBoard(show([1, 2], { dark: true, outcomes: ["bang"] }), 2)).map((m) => m.kind)).toEqual(["dark-out"]);
  // A hit that ends the game: no gong, but the finale.
  expect(boardMoments(lit(before), lit(after, { status: "ended", players: players([1]) })).map((m) => m.kind)).toEqual(["finale"]);
});

test("the show's phases follow the server, never ahead of it", () => {
  const fresh = show([1, 2, 3]);
  let s = startShow(fresh, Date.now());
  expect(s).toMatchObject({ phase: "intro", index: 0 });
  expect(startShow(show([1, 2, 3], { ago: 20000, outcomes: ["click"] }), Date.now())).toMatchObject({ phase: "aim", index: 1 }); // joined late: no intro
  expect(startShow(show([1], { outcomes: ["click"] }), Date.now()).phase).toBe("done"); // already over
  s = showPhaseEnd(s, "intro", fresh);
  expect(s).toMatchObject({ phase: "aim", index: 0, aimReady: false });
  // The outcome arrives while the aim is still playing: it waits for the aim.
  const first = show([1, 2, 3], { outcomes: ["click"] });
  s = showData(s, first);
  expect(s.phase).toBe("aim");
  s = showPhaseEnd(s, "aim", first);
  expect(s.phase).toBe("click");
  s = showPhaseEnd(s, "click", first);
  expect(s).toMatchObject({ phase: "aim", index: 1 });
  s = showPhaseEnd(s, "aim", first); // aiming, nothing resolved yet: holds
  expect(s).toMatchObject({ phase: "aim", index: 1, aimReady: true });
  // Fell behind (two more results at once): jump to the current shot, no replay.
  expect(showData(s, show([1, 2, 3], { outcomes: ["click", "click", "click"] })).phase).toBe("done");
  expect(showData(s, show([1, 2, 3], { outcomes: ["click", "click"] }), true)).toMatchObject({ phase: "aim", index: 2 }); // hidden tab
  expect(showData(s, show([1, 2, 3], { outcomes: ["click", "skipped"] }))).toMatchObject({ phase: "aim", index: 2 });
  // A bang that ends the game: the rest is skipped, the bang plays, then done.
  const decided = show([1, 2, 3], { outcomes: ["click", "bang", "skipped"] });
  s = showData(s, decided);
  expect(s.phase).toBe("bang");
  expect(showData(s, null).phase).toBe("bang"); // the show vanishing lets the shot finish
  expect(showPhaseEnd(s, "bang", null).phase).toBe("done");
  expect(currentShot(null)).toBe(-1);
});

// ---- The board ----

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
  await page.emulateMedia({ reducedMotion: "reduce" });
  const board = { data: initial, sockets: [] };
  await page.addInitScript(() => {
    window.__cues = [];
    window.addEventListener("board:sound", (e) => window.__cues.push(e.detail.kind));
  });
  await page.route("**/api/board/**", (route) => route.fulfill({ json: route.request().url().endsWith("/recap") ? recap : board.data }));
  await stubBroker(page, board.sockets);
  board.update = (data) => {
    board.data = data;
    const topic = Buffer.from("boards/g1/updates");
    const body = Buffer.from(JSON.stringify({ gameId: "g1", type: "board.updated" }));
    const packet = Buffer.concat([Buffer.from([0x30, 2 + topic.length + body.length, 0, topic.length]), topic, body]);
    for (const ws of board.sockets) ws.send(packet);
  };
  board.cues = () => page.evaluate(() => window.__cues);
  await page.goto("/#/board/g1");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  return board;
}

const overlay = (page) => page.getByTestId("board-roulette");

test("lit board: intro, aim, click and bang from live updates, then back to the board", async ({ page }) => {
  const board = await openBoard(page, lit(null));
  await expect(page.getByRole("list", { name: "Players" })).toBeVisible();
  board.update(lit(show([1, 2])));
  await expect(overlay(page)).toHaveAttribute("data-phase", "intro");
  await expect(page.getByTestId("roulette-counter")).toHaveText("2 players take a shot");
  await expect(page.getByRole("list", { name: "Players" })).toHaveCount(0); // the scene covers the board
  await expect(overlay(page)).toHaveAttribute("data-phase", "aim");
  await expect(page.getByTestId("roulette-counter")).toHaveText("Shot 1 of 2");
  await expect(page.getByTestId("roulette-name")).toHaveText("Player 1");
  await page.waitForTimeout(700); // aim holds: no outcome yet
  await expect(overlay(page)).toHaveAttribute("data-phase", "aim");
  await expect(page.getByTestId("roulette-result")).toHaveText("");

  board.update(lit(show([1, 2], { outcomes: ["click"] })));
  await expect(page.getByTestId("roulette-result")).toHaveText("Click. Player 1 survives.");
  await expect(page.getByTestId("roulette-name")).toHaveText("Player 2");
  board.update(lit(show([1, 2], { outcomes: ["click", "bang"] }), { players: players([2]) }));
  await expect(page.getByTestId("roulette-result")).toHaveText("BANG. Player 2 is out.");
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.locator(".tile", { hasText: "Player 2" })).toHaveClass(/eliminated/);
  const cues = await board.cues();
  expect(cues).toEqual(["rouletteSpin", "rouletteSpin", "rouletteClick", "rouletteSpin", "rouletteBang"]);
  expect(cues).not.toContain("elimination"); // no gong on top of the shot
});

test("dark board: an anonymous silhouette, click and bang, and no name, photo or id", async ({ page }) => {
  const board = await openBoard(page, darkBoard(null, 4));
  board.update(darkBoard(show([1, 2], { dark: true }), 4));
  await expect(overlay(page)).toHaveAttribute("data-phase", "aim");
  const html = async () => overlay(page).innerHTML();
  for (const text of ["Player", "p1", "p2", "photo"]) expect(await html()).not.toContain(text);
  await expect(page.getByTestId("roulette-name")).toHaveCount(0);
  board.update(darkBoard(show([1, 2], { dark: true, outcomes: ["bang"] }), 3));
  await expect(page.getByTestId("roulette-result")).toHaveText("BANG.");
  expect(await html()).not.toContain("Player");
  expect(await board.cues()).not.toContain("elimination");
});

test("joining mid-show starts at the current shot, without the intro or old results", async ({ page }) => {
  await openBoard(page, lit(show([0, 1, 2, 3], { ago: 21000, outcomes: ["click", "click"] })));
  await expect(overlay(page)).toHaveAttribute("data-phase", "aim");
  await expect(page.getByTestId("roulette-counter")).toHaveText("Shot 3 of 4");
  await expect(page.getByTestId("roulette-name")).toHaveText("Player 2");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__cues)).toEqual(["rouletteSpin"]);
});

test("a board that falls behind shows the current shot instead of replaying the backlog", async ({ page }) => {
  const board = await openBoard(page, lit(show([0, 1, 2, 3], { ago: 15000 })));
  await expect(page.getByTestId("roulette-counter")).toHaveText("Shot 1 of 4");
  board.update(lit(show([0, 1, 2, 3], { ago: 25000, outcomes: ["click", "click", "click"] })));
  await expect(page.getByTestId("roulette-counter")).toHaveText("Shot 4 of 4");
  await page.waitForTimeout(500);
  expect(await board.cues()).not.toContain("rouletteClick");
});

test("a deciding shot: the bang plays, then the winner flourish, and the board ends", async ({ page }) => {
  const board = await openBoard(page, lit(show([1, 0], { ago: 15000 }), { players: players([2, 3]) }));
  await expect(page.getByTestId("roulette-name")).toHaveText("Player 1");
  // Players 2 and 3 are already out; the hit on 1 leaves 0 as the winner.
  board.update(lit(show([1, 0], { outcomes: ["bang", "skipped"] }), { status: "ended", players: players([1, 2, 3]) }));
  await expect(page.getByTestId("roulette-result")).toHaveText("BANG. Player 1 is out.");
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.locator(".board")).toHaveAttribute("data-state", "ended");
  const cues = await board.cues();
  expect(cues.indexOf("rouletteBang")).toBeLessThan(cues.indexOf("winner"));
  expect(cues).not.toContain("elimination");
});

test("a show the game timer cuts short leaves without a result", async ({ page }) => {
  const board = await openBoard(page, lit(show([1, 2], { ago: 15000 })));
  await expect(overlay(page)).toHaveAttribute("data-phase", "aim");
  board.update(lit(null, { status: "ended", timer: { minutes: 30, endsAt: iso(Date.now()), remainingSeconds: 0, endReason: "timer" } }));
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.locator(".board")).toHaveAttribute("data-state", "ended");
  expect(await board.cues()).not.toContain("rouletteBang");
});

test("the roulette sounds schedule short, valid audio", async () => {
  const { synth } = await import("../src/boardSound.js");
  for (const kind of ["rouletteSpin", "rouletteClick", "rouletteBang"]) {
    const stops = [];
    const param = () => ({
      setValueAtTime(v, t) { expect(Number.isFinite(v) && t >= 1).toBe(true); },
      exponentialRampToValueAtTime(v, t) { expect(v > 0 && t >= 1).toBe(true); },
    });
    synth[kind]({
      currentTime: 1, destination: {}, sampleRate: 8000,
      createGain: () => ({ gain: param(), connect() {} }),
      createOscillator: () => ({ frequency: param(), connect() {}, start() {}, stop: (t) => stops.push(t) }),
      createBuffer: (_c, length) => ({ getChannelData: () => new Float32Array(length) }),
      createBufferSource: () => ({ connect() {}, start() {}, stop: (t) => stops.push(t) }),
    });
    expect(stops.length).toBeGreaterThan(0);
    expect(Math.max(...stops)).toBeLessThan(3);
  }
});
