import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { givePlayersPhotos } from "./helpers/photos.js";
import { openGameSection } from "./helpers/gameMenu.js";

// #149: Menu -> Team shows teammates as the live board's tiles, only after start.
test("team panel shows board tiles after start, dims an eliminated teammate live, and is absent in the lobby", async ({ browser, request }) => {
  const owner = await (await request.post("/api/games", { data: { name: `Team tiles ${Date.now()}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const auth = a => ({ Authorization: `Bearer ${a.token}` });
  const headers = auth(owner);
  const roster = await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Cara", "Dave"]);
  const players = roster.map(p => p.admission);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple."] } });
  expect((await request.patch(`${base}/settings`, { headers, data: { mode: "team" } })).ok()).toBe(true);
  const teams = [
    { name: "Red Rockets", playerIds: [roster[0].id, roster[1].id] },
    { name: "Blue Bombers", playerIds: [roster[2].id, roster[3].id] },
  ];
  expect((await request.put(`${base}/teams`, { headers, data: { teams } })).ok()).toBe(true);
  await givePlayersPhotos(request, base, headers);

  // Lobby: the saved teams are a draft and never reach a player.
  const lobbyView = await (await request.get(base, { headers: auth(players[0]) })).json();
  expect(lobbyView.status).toBe("lobby");
  expect(lobbyView.me.team).toBeUndefined();
  expect(JSON.stringify(lobbyView)).not.toContain("Red Rockets");

  expect((await request.post(`${base}/start`, { headers })).ok()).toBe(true);
  const getGame = async a => (await request.get(base, { headers: auth(a) })).json();

  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  try {
    // Alice and Bob are teammates; Alice's own view lists both, with herself marked "You".
    const viewer = players[0];
    const mate = players[1];
    const mateName = mate.game.me.name;
    await context.addInitScript(a => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), viewer);
    const page = await context.newPage();
    await page.goto(`/#/player/${owner.game.id}`);
    await openGameSection(page, "Team");
    const panel = page.getByRole("region", { name: "Your team" });
    await expect(panel.getByRole("heading", { name: "Your team: Red Rockets" })).toBeVisible();
    const tiles = panel.getByRole("list", { name: "Team members" }).getByRole("listitem");
    await expect(tiles).toHaveCount(2);
    await expect(panel.getByRole("listitem", { name: new RegExp(`^${viewer.game.me.name} \\(you\\), Active`) })).toBeVisible();
    const mateTile = panel.getByRole("listitem", { name: new RegExp(`^${mateName}, Active`) });
    await expect(mateTile).toBeVisible();
    await expect(mateTile.locator("img")).toHaveCount(1); // photo, not initials
    await expect(panel).not.toContainText("Blue Bombers");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);

    // The teammate is eliminated by a hunter; the tile dims without a reload.
    const states = await Promise.all(players.map(getGame));
    const hunterIndex = states.findIndex(s => s.me.victim?.id === mate.game.me.id);
    expect(hunterIndex).toBeGreaterThanOrEqual(0);
    const killer = players[hunterIndex];
    const claim = await (await request.post(`${base}/eliminations`, { headers: auth(killer), data: { victimId: mate.game.me.id } })).json();
    expect((await request.post(`${base}/eliminations/${claim.id}/response`, { headers: auth(mate), data: { accept: true } })).status()).toBe(200);
    const out = panel.getByRole("listitem", { name: new RegExp(`^${mateName}, Eliminated`) });
    await expect(out).toBeVisible();
    await expect(out).toHaveClass(/eliminated/);
    const view = await getGame(viewer);
    expect(view.me.team.members.map(m => m.status).sort()).toEqual(["active", "eliminated"]);
  } finally {
    await context.close();
    const state = await getGame(owner);
    if (state.status !== "ended") await request.post(`${base}/end`, { headers });
  }
});
