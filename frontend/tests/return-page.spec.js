import { test, expect } from "@playwright/test";
import { selfJoin, openJoinStep2, fillName, readRecoveryCode, acknowledgeRecovery } from "./helpers/selfJoin.js";

async function createGame(request) {
  const response = await request.post("/api/games", { data: { name: `Return ${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } });
  expect(response.status()).toBe(201);
  return response.json();
}
const codeField = (page) => page.getByLabel("Your private player code", { exact: true });
const enter = (page) => page.getByRole("button", { name: /Enter game/ });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("#/return shows the private-code form and an empty saved-games state, at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/#/return");
  await expect(page.getByRole("heading", { name: "Return with your private code" })).toBeVisible();
  await expect(page.getByLabel("Game invitation code", { exact: true })).toBeVisible();
  await expect(codeField(page)).toBeVisible();
  await expect(enter(page)).toBeVisible();
  // No games saved: the section still shows and says so.
  await expect(page.getByRole("heading", { name: "Return to a game" })).toBeVisible();
  await expect(page.getByText(/No games are saved on this device yet/)).toBeVisible();
  await expect(page.locator(".game-link")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Join a game with a lobby code/ })).toHaveAttribute("href", "#/player");
  expect(await noOverflow(page)).toBe(true);
});

test("a private code from a fresh browser admits the player to #/player/<id>", async ({ browser, request }) => {
  const owner = await createGame(request);
  const player = await selfJoin(request, owner.game.invitationCode, "Return Person");
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto("/#/return");
    await page.getByLabel("Game invitation code", { exact: true }).fill(owner.game.invitationCode);
    await codeField(page).fill(player.recoveryCode);
    await enter(page).click();
    await expect(page).toHaveURL(new RegExp(`#/player/${owner.game.id}$`));
    await expect(page.getByText("Playing as Return Person", { exact: true })).toBeVisible();
    // The same player, nobody new.
    expect((await (await request.get(`/api/games/${owner.game.id}`, { headers: { Authorization: `Bearer ${owner.token}` } })).json()).players).toHaveLength(1);
    // The game is now listed on the return page: as this tab's own access here, and as a
    // game remembered on this device in another tab.
    await page.goto("/#/return");
    await expect(page.locator(".game-link").filter({ hasText: owner.game.name })).toContainText("Player");
    await expect(page.locator(".game-link").filter({ hasText: owner.game.name })).not.toContainText(owner.game.invitationCode); // #150
    const other = await context.newPage();
    await other.goto("/#/return");
    await expect(other.locator(".game-link").filter({ hasText: owner.game.name })).toContainText("remembered on this device");
    await expect(other.locator(".game-link").filter({ hasText: owner.game.name })).not.toContainText(owner.game.invitationCode); // #150
  } finally {
    await context.close();
  }
});

test("a wrong private code is refused and the form stays on #/return", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.goto("/#/return");
  await page.getByLabel("Game invitation code", { exact: true }).fill(owner.game.invitationCode);
  await codeField(page).fill("WRONG123");
  await enter(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("#/return");
  await expect(codeField(page)).toBeVisible();
});

test("a saved game opens from the list, and the home page shows only a link", async ({ browser, request }) => {
  const owner = await createGame(request);
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openJoinStep2(page, owner.game.invitationCode, owner.game.name);
    await fillName(page, "Saved Person");
    await page.getByRole("button", { name: "Join game", exact: true }).click();
    await readRecoveryCode(page);
    await acknowledgeRecovery(page);
    await expect(page.getByText("Playing as Saved Person", { exact: true })).toBeVisible();

    // A new tab shares the saved game (localStorage and the cookie) but not this tab's access.
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 360, height: 800 });
    await tab.goto("/#/");
    await expect(tab.getByRole("link", { name: "Return to a game →" })).toHaveAttribute("href", "#/return");
    await expect(tab.locator(".saved")).toHaveCount(0); // the inline list is gone from home
    await expect(tab.getByText(owner.game.name)).toHaveCount(0);
    expect(await noOverflow(tab)).toBe(true);
    await tab.getByRole("link", { name: "Return to a game →" }).click();
    await expect(tab).toHaveURL(/#\/return$/);
    const entry = tab.locator(".game-link").filter({ hasText: owner.game.name });
    await expect(entry).toContainText("remembered on this device");
    expect(await noOverflow(tab)).toBe(true);
    await entry.click();
    await expect(tab.getByText("Playing as Saved Person", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("this tab's organizer games are listed too, and the organizer page keeps its own list", async ({ browser, request }) => {
  const owner = await createGame(request);
  const context = await browser.newContext();
  await context.addInitScript((access) => {
    if (!sessionStorage.getItem("elimin8.access.v1")) sessionStorage.setItem("elimin8.access.v1", JSON.stringify([access]));
  }, owner);
  const page = await context.newPage();
  try {
    await page.goto("/#/return");
    await expect(page.locator(".game-link").filter({ hasText: owner.game.name })).toContainText(`Organizer · ${owner.game.invitationCode}`); // the organizer still sees it (#150)
    await page.goto("/#/organizer");
    await expect(page.locator(".game-link").filter({ hasText: owner.game.name })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("the join pages link to #/return and the link works", async ({ page }) => {
  await page.goto("/#/player");
  const link = page.getByRole("link", { name: /Already playing\? Return to a game/ });
  await expect(link).toHaveAttribute("href", "#/return");
  await link.click();
  await expect(page).toHaveURL(/#\/return$/);
  await expect(page.getByRole("heading", { name: "Return with your private code" })).toBeVisible();
  // And back to joining from there.
  await page.getByRole("link", { name: /Join a game with a lobby code/ }).click();
  await expect(page).toHaveURL(/#\/player$/);
  await expect(page.getByLabel("Lobby code", { exact: true })).toBeVisible();
});
