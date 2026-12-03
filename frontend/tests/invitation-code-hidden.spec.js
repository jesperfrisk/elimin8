import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { openGameSection } from "./helpers/gameMenu.js";

// #150: players never see the game invitation code on any screen; the organizer
// still does. The API keeps returning it to players (it is needed for private-code
// login and saved games), so this is a rendering check on the pages themselves.

const auth = (a) => ({ Authorization: `Bearer ${a.token}` });

async function open(browser, access, gameId, role) {
  const context = await browser.newContext();
  await context.addInitScript((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), access);
  const page = await context.newPage();
  await page.goto(`/#/${role}/${gameId}`);
  await expect(page.getByText("Live updates connected", { exact: true })).toBeVisible();
  return { context, page };
}

// The code must be nowhere in the rendered text of the page.
const expectNoCode = (page, code) => expect(page.locator("body")).not.toContainText(code);

test("a player never sees the invitation code (lobby, active, eliminated, withdrawn, ended); the organizer does", async ({ browser, request }) => {
  const owner = await (await request.post("/api/games", { data: { name: `Hidden code ${Date.now()}` } })).json();
  const code = owner.game.invitationCode;
  const base = `/api/games/${owner.game.id}`;
  const headers = auth(owner);
  const joined = await selfJoinPlayers(request, code, ["Alice", "Bob", "Cara", "Dan"]);
  const players = joined.map((p) => p.admission);
  const contexts = [];
  const track = (opened) => (contexts.push(opened.context), opened.page);
  try {
    // Lobby: the player's page shows the lobby but not the code; the organizer sees the
    // code, the copy buttons and the join QR.
    const lobbyPlayer = track(await open(browser, players[0], owner.game.id, "player"));
    await expect(lobbyPlayer.getByText("Lobby open", { exact: true })).toBeVisible();
    await expect(lobbyPlayer.getByText("Game invitation code", { exact: true })).toHaveCount(0);
    await expect(lobbyPlayer.getByRole("img", { name: "Scan to join this lobby" })).toHaveCount(0);
    await expectNoCode(lobbyPlayer, code);

    const organizer = track(await open(browser, owner, owner.game.id, "organizer"));
    await expect(organizer.getByText("Game invitation code", { exact: true })).toBeVisible();
    await expect(organizer.locator(".invitation code")).toHaveText(code);
    await expect(organizer.locator(".invitation").getByRole("button", { name: "Copy" })).toBeVisible();
    await expect(organizer.getByRole("img", { name: "Scan to join this lobby" })).toBeVisible();
    await expect(organizer.getByRole("button", { name: "Copy lobby code", exact: true })).toBeVisible();
    await expect(organizer.locator("body")).toContainText(code);

    // Active: every section of the hamburger menu, for a hunting player.
    await request.post(`${base}/missions`, { headers, data: { texts: ["Shake hands", "Say pineapple", "Give a high-five", "Wave"] } });
    expect((await request.post(`${base}/start`, { headers })).status()).toBe(200);
    const game = async (a) => (await request.get(base, { headers: auth(a) })).json();
    const byId = (id) => players.find((p) => p.game.me.id === id);
    const killer = players[0];
    const victim = byId((await game(killer)).me.victim.id);
    const withdrawer = players.find((p) => p !== killer && p !== victim);
    const bystander = players.find((p) => p !== killer && p !== victim && p !== withdrawer);

    const huntPage = track(await open(browser, bystander, owner.game.id, "player"));
    await expect(huntPage.getByRole("region", { name: "Your victim", exact: true })).toBeVisible();
    await expectNoCode(huntPage, code);
    for (const section of ["Board", "Me", "Hunt"]) {
      await openGameSection(huntPage, section);
      await expectNoCode(huntPage, code);
    }
    await organizer.reload();
    await expect(organizer.locator(".invitation code")).toHaveText(code);

    // Eliminated: the victim's own page after the kill is confirmed.
    const victimPage = track(await open(browser, victim, owner.game.id, "player"));
    const claim = await (await request.post(`${base}/eliminations`, { headers: auth(killer), data: { victimId: victim.game.me.id } })).json();
    expect((await request.post(`${base}/eliminations/${claim.id}/response`, { headers: auth(victim), data: { accept: true } })).status()).toBe(200);
    await expect.poll(async () => (await game(victim)).me.status).toBe("eliminated");
    await victimPage.reload();
    await expect(victimPage.getByText("Live updates connected", { exact: true })).toBeVisible();
    await expectNoCode(victimPage, code);

    // Withdrawn: the same, for a player who left.
    const leave = await (await request.post(`${base}/withdrawals`, { headers: auth(withdrawer) })).json();
    expect((await request.post(`${base}/withdrawals/confirm`, { headers: auth(withdrawer), data: { withdrawalToken: leave.withdrawalToken } })).status()).toBe(204);
    const withdrawnPage = track(await open(browser, withdrawer, owner.game.id, "player"));
    await expect.poll(async () => (await game(withdrawer)).me.status).toBe("withdrawn");
    await expectNoCode(withdrawnPage, code);

    // Ended: every player, and the organizer still sees it.
    expect((await request.post(`${base}/end`, { headers })).status()).toBe(200);
    for (const page of [huntPage, victimPage, withdrawnPage]) {
      await page.reload();
      await expect(page.getByText("Game ended", { exact: true })).toBeVisible();
      await expectNoCode(page, code);
    }
    await organizer.reload();
    await expect(organizer.getByText("Game ended", { exact: true })).toBeVisible();
    await expect(organizer.locator(".invitation code")).toHaveText(code);
  } finally {
    for (const context of contexts) await context.close();
  }
});
