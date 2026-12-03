import { test, expect } from "@playwright/test";
import { selfJoin, fillName, waitForJoinStep2, readRecoveryCode, acknowledgeRecovery } from "./helpers/selfJoin.js";

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function createLobby(request) {
  const response = await request.post("/api/games", { data: { name: `Remove ${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } });
  expect(response.status()).toBe(201);
  return response.json();
}

async function openOrganizer(page, owner) {
  await page.goto("/");
  await page.evaluate((admission) => {
    const { token, expiresAt, role, clientPrefix, topic, game } = admission;
    sessionStorage.setItem("elimin8.access.v1", JSON.stringify([{ token, expiresAt, role, clientPrefix, topic, game }]));
  }, owner);
  await page.goto(`/#/organizer/${owner.game.id}`);
  await page.reload();
  await expect(page.getByRole("region", { name: "Player roster" })).toBeVisible();
}

const rosterRow = (page, name) => page.getByRole("row").filter({ hasText: name });

test("organizer removes a lobby player: their open tab shows the removed state and they can rejoin", async ({ browser, request }) => {
  const owner = await createLobby(request);
  const invitation = owner.game.invitationCode;
  const alex = await selfJoin(request, invitation, "Alex Removable");
  await selfJoin(request, invitation, "Bob Stays");

  const organizerContext = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const playerContext = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    // The player has the lobby open in a tab.
    await playerContext.addInitScript((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), alex.admission);
    const playerPage = await playerContext.newPage();
    await playerPage.goto(`/#/player/${owner.game.id}`);
    await expect(playerPage.getByText("Playing as Alex Removable", { exact: true })).toBeVisible();

    const organizerPage = await organizerContext.newPage();
    await openOrganizer(organizerPage, owner);
    await expect(rosterRow(organizerPage, "Alex Removable")).toBeVisible();
    // Phone width: the roster and its Remove buttons fit without sideways scrolling of the page.
    expect(await organizerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Cancelling the dialog removes nobody.
    const messages = [];
    organizerPage.once("dialog", (dialog) => {
      messages.push(dialog.message());
      dialog.dismiss();
    });
    await rosterRow(organizerPage, "Alex Removable").getByRole("button", { name: "Remove Alex Removable" }).click();
    await expect(rosterRow(organizerPage, "Alex Removable")).toBeVisible();
    expect(messages[0]).toBe("Remove Alex Removable from the lobby? They can join again with the lobby code.");

    organizerPage.once("dialog", (dialog) => dialog.accept());
    await rosterRow(organizerPage, "Alex Removable").getByRole("button", { name: "Remove Alex Removable" }).click();
    await expect(rosterRow(organizerPage, "Alex Removable")).toHaveCount(0);
    await expect(rosterRow(organizerPage, "Bob Stays")).toBeVisible();

    // The API agrees: Alex is off the roster, the count is down, and their token is dead.
    const game = await (await request.get(`/api/games/${owner.game.id}`, { headers: auth(owner.token) })).json();
    expect(game.players.map((p) => p.name)).toEqual(["Bob Stays"]);
    expect(game.joinedCount).toBe(1);
    const dead = await request.get(`/api/games/${owner.game.id}`, { headers: auth(alex.admission.token) });
    expect(dead.status()).toBe(401);
    expect((await dead.json()).code).toBe("player_removed");

    // The player's open tab says so, with no crash and no sign-in form.
    await expect(playerPage.getByRole("heading", { name: "You were removed from this lobby" })).toBeVisible();
    expect(await playerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // They are not blocked: the same name joins again as a new player.
    await playerPage.goto(`/#/join/${invitation}`);
    await waitForJoinStep2(playerPage);
    await fillName(playerPage, "Alex Removable");
    await playerPage.getByRole("button", { name: "Join game", exact: true }).click();
    expect((await readRecoveryCode(playerPage)).length).toBe(8);
    await acknowledgeRecovery(playerPage);
    await expect(playerPage.getByText("Playing as Alex Removable", { exact: true })).toBeVisible();
    const rejoined = await (await request.get(`/api/games/${owner.game.id}`, { headers: auth(owner.token) })).json();
    expect(rejoined.players.map((p) => p.name).sort()).toEqual(["Alex Removable", "Bob Stays"]);
    expect(rejoined.players.find((p) => p.name === "Alex Removable").id).not.toBe(alex.id);
  } finally {
    await organizerContext.close();
    await playerContext.close();
  }
});

test("Remove stays on the roster during the game (#167) and is gone once the game has ended", async ({ page, request }) => {
  const owner = await createLobby(request);
  await selfJoin(request, owner.game.invitationCode, "Cleo One");
  await selfJoin(request, owner.game.invitationCode, "Dan Two");
  expect((await request.post(`${base(owner)}/missions`, { headers: auth(owner.token), data: { texts: ["Say the word"] } })).status()).toBe(201);
  await openOrganizer(page, owner);
  await expect(page.getByRole("button", { name: "Remove Cleo One" })).toBeVisible();
  expect((await request.post(`${base(owner)}/start`, { headers: auth(owner.token) })).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole("button", { name: "End game" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Cleo One" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Eliminate Cleo One" })).toBeVisible();
  expect((await request.post(`${base(owner)}/end`, { headers: auth(owner.token) })).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole("button", { name: /^(Remove|Eliminate) / })).toHaveCount(0);
});

const base = (owner) => `/api/games/${owner.game.id}`;
