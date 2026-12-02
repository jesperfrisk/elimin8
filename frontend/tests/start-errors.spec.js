import { test, expect } from "@playwright/test";
import { selfJoin } from "./helpers/selfJoin.js";
import { givePlayersPhotos } from "./helpers/photos.js";
import { openStartModal } from "./helpers/startModal.js";

test("start errors stay visible inside the start modal and explain how to recover", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/organizer");
  await page.getByLabel("Game name", { exact: true }).fill(`Start errors ${Date.now()}`);
  await page.getByRole("button", { name: "Create game" }).click();
  await expect(page.getByText("Lobby open", { exact: true })).toBeVisible();
  const owner = await page.evaluate(() => JSON.parse(sessionStorage.getItem("elimin8.access.v1"))[0]);
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  await selfJoin(request, owner.game.invitationCode, "Alice");
  await expect(page.getByRole("row").filter({ hasText: "Alice" }).getByText("Joined", { exact: true })).toBeVisible();

  // One joined player: the modal explains why Start is unavailable.
  let modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await expect(modal).toContainText("At least two players must join");
  await expect(modal.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await modal.getByRole("button", { name: "Cancel" }).first().click();
  await expect(modal).toHaveCount(0);

  await selfJoin(request, owner.game.invitationCode, "Bob");
  await expect(page.getByRole("row").filter({ hasText: "Bob" }).getByText("Joined", { exact: true })).toBeVisible();

  // Photo gate: Start stays disabled and the missing players are listed.
  modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await expect(modal.getByTestId("missing-photos")).toContainText("Alice Tester");
  await expect(modal.getByTestId("missing-photos")).toContainText("Bob Tester");
  await expect(modal.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await givePlayersPhotos(request, base, headers);
  await expect(modal.getByTestId("missing-photos")).toHaveCount(0);
  await modal.getByRole("button", { name: "Cancel" }).first().click();

  const alert = () => page.getByRole("dialog", { name: "Start game" }).getByRole("alert");
  async function startAndExpect(message) {
    const dialog = await openStartModal(page);
    await dialog.getByRole("button", { name: "Individual", exact: true }).click();
    await dialog.getByRole("button", { name: "Start", exact: true }).click();
    await expect(alert()).toContainText(message);
    await dialog.getByRole("button", { name: "Cancel" }).first().click();
    await expect(page.getByText("Lobby open", { exact: true })).toBeVisible();
  }
  await startAndExpect("Add or enable at least one mission");
  const added = await (await request.post(`${base}/missions`, { headers, data: { texts: ["Disabled task"] } })).json();
  await request.patch(`${base}/missions/${added.missions[0].id}`, { headers, data: { enabled: false } });
  await expect(page.getByText("0 enabled / 1 total", { exact: true })).toBeVisible();
  await startAndExpect("Add or enable at least one mission");
  let failure;
  await page.route("**/api/games/*/start", (route) => failure.abort
    ? route.abort("failed")
    : route.fulfill({ status: failure.status, contentType: "application/json", body: JSON.stringify({ error: failure.error || "Generic server response" }) }));
  for (const [status, expected, error] of [
    [400, "data is invalid or too large"],
    [401, "organizer access is invalid or expired"],
    [403, "Only this game's organizer can start it"],
    [404, "game could not be found"],
    [409, "already started", "This game has already started. Refresh the game to see its current state."],
    [409, "cannot be started again", "This game has ended and cannot be started again. Create a new game to play again."],
    [409, "Refresh the game and try again", "The game changed while you were working. Refresh the game and try again."],
    [429, "Too many requests"],
    [500, "could not confirm whether the game started"],
    [502, "could not confirm whether the game started"],
  ]) {
    failure = { status, error };
    await startAndExpect(expected);
  }
  failure = { abort: true };
  await startAndExpect("Check your connection and refresh the game");
  await page.unroute("**/api/games/*/start");
  await request.patch(`${base}/missions/${added.missions[0].id}`, { headers, data: { enabled: true } });
  await expect(page.getByText("1 enabled / 1 total", { exact: true })).toBeVisible();
  const dialog = await openStartModal(page);
  await dialog.getByRole("button", { name: "Individual", exact: true }).click();
  await dialog.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText("Game active", { exact: true })).toBeVisible();
  expect((await request.post(`${base}/start`, { headers })).status()).toBe(409);
  await request.post(`${base}/end`, { headers });
  const ended = await request.post(`${base}/start`, { headers });
  expect(ended.status()).toBe(409);
  expect((await ended.json()).error).toContain("has ended and cannot be started again");
});

test("the server refuses to start while a joined player has no photo", async ({ request }) => {
  const owner = await (await request.post("/api/games", { data: { name: `Photo gate ${Date.now()}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  const alice = await selfJoin(request, owner.game.invitationCode, "Alice");
  await selfJoin(request, owner.game.invitationCode, "Bob");
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple."] } });
  const refused = await request.post(`${base}/start`, { headers });
  expect(refused.status()).toBe(409);
  const body = await refused.json();
  expect(body.missingPhotos.map((p) => p.name).sort()).toEqual(["Alice Tester", "Bob Tester"]);
  expect(body.missingPhotos.find((p) => p.name === "Alice Tester").id).toBe(alice.id);
  await givePlayersPhotos(request, base, headers);
  expect((await request.post(`${base}/start`, { headers })).status()).toBe(200);
  await request.post(`${base}/end`, { headers });
});
