import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { openStartModal } from "./helpers/startModal.js";

// Photos are fully optional (#146): the organizer starts through the modal with
// photo-less players, and everyone without a photo shows initials.
test("start a game with photo-less players; hunt card and board show initials", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/organizer");
  await page.getByLabel("Game name", { exact: true }).fill(`No photos ${Date.now()}`);
  await page.getByRole("button", { name: "Create game" }).click();
  await expect(page.getByText("Lobby open", { exact: true })).toBeVisible();
  const owner = await page.evaluate(() => JSON.parse(sessionStorage.getItem("elimin8.access.v1"))[0]);
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  const joined = await selfJoinPlayers(request, owner.game.invitationCode, ["Jack Florberg", "Bob Builder"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple."] } });
  await expect(page.getByRole("row").filter({ hasText: "Bob Builder" }).getByText("Joined", { exact: true })).toBeVisible();

  const modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await expect(modal).not.toContainText(/photo/i);
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText("Game active", { exact: true })).toBeVisible();

  // The hunter's hero card shows the victim's initials, not a blank or broken image.
  const view = await (await request.get(base, { headers: { Authorization: `Bearer ${joined[0].admission.token}` } })).json();
  const victim = view.me.victim;
  expect(victim.photoUrl).toBeUndefined();
  const hunter = victim.name === "Bob Builder" ? joined[0] : joined[1];
  await page.evaluate((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), hunter.admission);
  await page.goto(`/#/player/${owner.game.id}`);
  await page.reload();
  const hero = page.getByRole("region", { name: "Your victim", exact: true });
  await expect(hero.getByText(victim.name, { exact: true })).toBeVisible();
  await expect(hero.locator(".avatar-initials")).toHaveText(victim.name === "Bob Builder" ? "BB" : "JF");
  await expect(hero.locator("img")).toHaveCount(0);

  // The public board shows initials for everyone.
  await page.goto(`/#/board/${owner.game.id}`);
  await expect(page.locator(".tile")).toHaveCount(2);
  await expect(page.locator('.tile[aria-label^="Jack Florberg,"] .avatar-initials')).toHaveText("JF");
  await expect(page.locator(".tile img.avatar-photo")).toHaveCount(0);
  await request.post(`${base}/end`, { headers });
});
