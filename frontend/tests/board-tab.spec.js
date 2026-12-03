import { test, expect } from "@playwright/test";
import { givePlayersPhotos } from "./helpers/photos.js";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { openGameSection } from "./helpers/gameMenu.js";

// #148: the player menu's Board tab is the TV live board, not a separate list.
test("Board tab shows the live board, updates on elimination, fits 360px, and the killboard endpoint is gone", async ({ browser, request }) => {
  const owner = await (await request.post("/api/games", { data: { name: `Board tab ${Date.now()}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const auth = a => ({ Authorization: `Bearer ${a.token}` });
  const headers = auth(owner);
  const roster = await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Charlie", "Dana"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Shake hands", "Say pineapple", "Give a high-five", "Hum a tune"] } });
  const players = roster.map(player => player.admission);
  await givePlayersPhotos(request, base, headers);
  expect((await request.post(`${base}/start`, { headers })).status()).toBe(200);
  const getGame = async a => (await request.get(base, { headers: auth(a) })).json();

  const killer = players[0];
  const killerState = await getGame(killer);
  const victim = players.find(p => p.game.me.id === killerState.me.victim.id);
  const observer = players.find(p => p !== killer && p !== victim);
  const victimName = victim.game.me.name;

  // The old authenticated endpoint no longer exists.
  expect((await request.get(`${base}/killboard`, { headers: auth(observer) })).status()).toBe(404);

  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const errors = [];
  try {
    await context.addInitScript(a => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), observer);
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`/#/player/${owner.game.id}`);
    await openGameSection(page, "Board");
    const board = page.locator(".board.embedded");
    await expect(board).toBeVisible();
    await expect(board.getByRole("list", { name: "Players" }).getByRole("listitem")).toHaveCount(4);
    await expect(board.getByTestId("board-active")).toContainText("4");
    await expect(board.getByRole("status").filter({ hasText: "Live" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Kill Board" })).toHaveCount(0);
    // Phone width: no horizontal overflow of the page, the board fits the viewport.
    const box = await board.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(361);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);
    const victimTile = board.getByRole("listitem", { name: new RegExp(`^${victimName}, Active`) });
    await expect(victimTile).toBeVisible();

    // Elimination: the observer performs no action; MQTT moves the tile.
    const claim = await (await request.post(`${base}/eliminations`, { headers: auth(killer), data: { victimId: victim.game.me.id } })).json();
    expect((await request.post(`${base}/eliminations/${claim.id}/response`, { headers: auth(victim), data: { accept: true } })).status()).toBe(200);
    await expect(board.getByRole("listitem", { name: new RegExp(`^${victimName}, Eliminated`) })).toBeVisible();
    await expect(board.getByTestId("board-active")).toContainText("3");
    await expect(board).not.toContainText(/mission|victim|killed by/i);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    const state = await getGame(owner);
    if (state.status !== "ended") await request.post(`${base}/end`, { headers });
  }
});
