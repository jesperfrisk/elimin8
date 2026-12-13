import { test, expect } from "@playwright/test";

// #176: the round countdown on the lit and dark live boards. Everything is
// stubbed (API, MQTT), so this needs only the frontend being served.

const round = (number, remainingSeconds, endsAt = "2030-01-01T00:00:00Z") => ({ number, endsAt, remainingSeconds });
const base = { gameId: "g1", name: "Mock game", status: "active", timer: null, round: null };
const lit = (over = {}) => ({
  ...base, dark: null,
  players: [{ id: "p0", number: 1, name: "Player 0", status: "active" }, { id: "p1", number: 2, name: "Player 1", status: "active" }],
  activeCount: 2, ...over,
});
const counts = (over = {}) => ({ ...base, dark: "counts", players: [], activeCount: 3, outCount: 1, ...over });
const black = (over = {}) => ({ ...base, dark: "black", players: [], ...over });

async function openBoard(page, initial) {
  const board = { data: initial, sockets: [] };
  await page.route("**/api/board/**", (route) => route.fulfill({ json: board.data }));
  await page.routeWebSocket("**/api/mqtt", (ws) => {
    board.sockets.push(ws);
    ws.onMessage((message) => {
      const b = Buffer.from(message);
      const type = b[0] >> 4;
      if (type === 1) ws.send(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      else if (type === 8) ws.send(Buffer.from([0x90, 0x03, b[2], b[3], 0x01]));
      else if (type === 12) ws.send(Buffer.from([0xd0, 0x00]));
    });
  });
  board.update = (data) => {
    board.data = data;
    const topic = Buffer.from("boards/g1/updates");
    const body = Buffer.from(JSON.stringify({ gameId: "g1", type: "board.updated" }));
    const packet = Buffer.concat([Buffer.from([0x30, 2 + topic.length + body.length, 0, topic.length]), topic, body]);
    for (const ws of board.sockets) ws.send(packet);
  };
  await page.goto("/#/board/g1");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  return board;
}

test("the lit board shows the round next to, and apart from, the game's time left", async ({ page }) => {
  const timer = { minutes: 60, endsAt: "2030-01-01T00:00:00Z", remainingSeconds: 3000, endReason: null };
  const board = await openBoard(page, lit({ timer, round: round(3, 125) }));
  await expect(page.locator(".board-round")).toContainText("Round 3");
  await expect(page.getByTestId("board-round-countdown")).toHaveText(/^00:0(2:0\d|1:5\d)$/);
  await expect(page.getByTestId("board-countdown")).toBeVisible(); // the game clock is its own thing
  await expect(page.getByTestId("board-round-countdown")).not.toHaveText(/^00:(4\d|50)/);
  // A new round arrives live.
  board.update(lit({ timer, round: round(4, 1200) }));
  await expect(page.locator(".board-round")).toContainText("Round 4");
  await expect(page.getByTestId("board-round-countdown")).toHaveText(/^00:(20:00|19:5\d)$/);
  // Rounds turned off: gone again.
  board.update(lit({ timer }));
  await expect(page.getByTestId("board-round-countdown")).toHaveCount(0);
});

test("the dark board with numbers keeps its numbers and adds a small round line", async ({ page }) => {
  const board = await openBoard(page, counts({ round: round(2, 600) }));
  await expect(page.getByTestId("dark-alive")).toHaveText("3");
  const line = page.getByTestId("dark-round");
  await expect(line).toContainText("Round 2");
  await expect(line.getByRole("timer")).toHaveText(/^00:(10:00|09:5\d)$/);
  for (const size of [{ width: 360, height: 740 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await expect(line).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Quiet: much smaller than the numbers, and clear of them.
    const num = await page.getByTestId("dark-alive").boundingBox();
    const small = await line.boundingBox();
    expect(small.height).toBeLessThan(num.height / 2);
    expect(small.y).toBeGreaterThanOrEqual(num.y + num.height - 1);
  }
  board.update(counts({ round: round(3, 1200) }));
  await expect(line).toContainText("Round 3");
  board.update(counts());
  await expect(line).toHaveCount(0);
});

test("the completely dark board shows the round under its clock", async ({ page }) => {
  const board = await openBoard(page, black({ round: round(5, 90) }));
  await expect(page.getByTestId("board-clock")).toBeVisible();
  const line = page.getByTestId("dark-round");
  await expect(line).toContainText("Round 5");
  await expect(line.getByRole("timer")).toHaveText(/^00:01:(30|29)$/);
  await expect(page.getByText(/alive|survivors|active/i)).toHaveCount(0);
  for (const size of [{ width: 360, height: 740 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(size);
    await expect(line).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  board.update(black());
  await expect(line).toHaveCount(0);
});
