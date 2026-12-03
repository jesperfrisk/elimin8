import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { givePlayersPhotos } from "./helpers/photos.js";
import { openStartModal } from "./helpers/startModal.js";
import { openGameSection } from "./helpers/gameMenu.js";
import { withoutOwnVictimTeam } from "./helpers/teamPrivacy.js";

test("organizer sets up teams in the start modal, player sees only their own team", async ({ page, browser, request }) => {
  await page.goto("/#/organizer");
  await page.getByLabel("Game name", { exact: true }).fill(`Teams ${Date.now()}`);
  await page.getByRole("button", { name: "Create game" }).click();
  await expect(page.getByText("Lobby open", { exact: true })).toBeVisible();
  const owner = await page.evaluate(() => JSON.parse(sessionStorage.getItem("elimin8.access.v1"))[0]);
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  const roster = { players: await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Cara", "Dave"]) };
  const players = roster.players.map(player => player.admission);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple."] } });

  // The inline mode toggle / team editor is gone; Start game opens the modal.
  await expect(page.getByRole("region", { name: "Teams", exact: true })).toHaveCount(0);
  await givePlayersPhotos(request, base, headers);
  await expect(page.getByRole("row").filter({ hasText: "Dave" }).getByText("Joined", { exact: true })).toBeVisible();

  const modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Teams", exact: true }).click();
  await modal.getByLabel("Number of teams").fill("2");
  await modal.getByRole("button", { name: "Randomize" }).click();
  await expect(modal.getByRole("group", { name: /Team \d/ })).toHaveCount(2);
  await expect(modal.getByTestId("team-blocker")).toHaveCount(0);
  const start = modal.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeEnabled();

  // Reshuffle keeps a valid split; then rename a team by hand.
  await modal.getByRole("button", { name: "Reshuffle" }).click();
  // Wait for the reshuffle to settle (the button reads "Working…" meanwhile);
  // otherwise its response overwrites the rename typed below.
  await expect(start).toBeEnabled();
  await expect(modal.getByRole("group", { name: /Team \d/ })).toHaveCount(2);
  await modal.getByLabel("Team name").first().fill("Red Rockets");
  await expect(modal.getByRole("group", { name: "Red Rockets" })).toBeVisible();

  await start.click();
  await expect(page.getByText("Game active", { exact: true })).toBeVisible();

  const organizerView = await (await request.get(base, { headers })).json();
  const red = organizerView.teams.find(t => t.name === "Red Rockets");
  const other = organizerView.teams.find(t => t.name !== "Red Rockets");
  const names = Object.fromEntries(roster.players.map(p => [p.id, p.name]));
  const member = players.find(p => red.playerIds.includes(p.game.me.id));

  const context = await browser.newContext();
  try {
    await context.addInitScript(a => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), member);
    const responses = [];
    const playerPage = await context.newPage();
    playerPage.on("response", async r => {
      if (r.url().includes(`/api/games/${owner.game.id}`)) responses.push(await r.text().catch(() => ""));
    });
    await playerPage.goto(`/#/player/${owner.game.id}`);
    await openGameSection(playerPage, "Team");
    const own = playerPage.getByRole("region", { name: "Your team" });
    await expect(own.getByRole("heading", { name: "Your team: Red Rockets" })).toBeVisible();
    for (const id of red.playerIds) {
      if (id !== member.game.me.id) await expect(own).toContainText(names[id]);
    }
    await expect(playerPage.getByText(other.name)).toHaveCount(0);
    // The hunter's own victim card may name the victim's team (#125); nothing else may.
    expect(responses.some(b => withoutOwnVictimTeam(b).includes(other.name))).toBe(false);
  } finally {
    await context.close();
  }
});

test("manual team assignment in the modal blocks Start until every player is on a team; cancel starts nothing", async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/#/organizer");
  await page.getByLabel("Game name", { exact: true }).fill(`Manual teams ${Date.now()}`);
  await page.getByRole("button", { name: "Create game" }).click();
  await expect(page.getByText("Lobby open", { exact: true })).toBeVisible();
  const owner = await page.evaluate(() => JSON.parse(sessionStorage.getItem("elimin8.access.v1"))[0]);
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Cara", "Dave"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple."] } });
  await expect(page.getByRole("row").filter({ hasText: "Dave" }).getByText("Joined", { exact: true })).toBeVisible();

  let modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Teams", exact: true }).click();
  await modal.getByRole("button", { name: "Assign manually" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(modal.getByTestId("team-blocker")).toContainText("4 unassigned");
  await expect(modal.getByTestId("missing-photos")).toHaveCount(0); // photos are optional (#146)
  await expect(modal.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await modal.getByRole("button", { name: "Cancel" }).first().click();
  await expect(modal).toHaveCount(0);
  expect((await (await request.get(base, { headers })).json()).status).toBe("lobby");

  modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Teams", exact: true }).click();
  await modal.getByRole("button", { name: "Assign manually" }).click();
  await modal.getByRole("combobox", { name: /Alice Tester/ }).selectOption({ index: 1 });
  await modal.getByRole("combobox", { name: /Bob Tester/ }).selectOption({ index: 1 });
  await expect(modal.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await modal.getByRole("combobox", { name: /Cara Tester/ }).selectOption({ index: 2 });
  await expect(modal.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  // Two teams of two: a 2-vs-1 split of three has no team-safe victim circle, so the server refuses it.
  await modal.getByRole("combobox", { name: /Dave Tester/ }).selectOption({ index: 2 });
  await expect(modal.getByTestId("team-blocker")).toHaveCount(0);
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText("Game active", { exact: true })).toBeVisible();
  const view = await (await request.get(base, { headers })).json();
  expect(view.teams).toHaveLength(2);
  await request.post(`${base}/end`, { headers });
});
