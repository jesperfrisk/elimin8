import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { openStartModal } from "./helpers/startModal.js";

// #176: round settings and countdowns. Needs the real backend (the Docker stack).
// The last test waits for one real one-minute round to roll over.

const auth = (a) => ({ Authorization: `Bearer ${a.token}` });
const MINUTES = "Minutes per round (1 to 240)";

async function lobby(request) {
  const owner = await (await request.post("/api/games", { data: { name: `Rounds ${Date.now()}-${Math.random().toString(36).slice(2, 6)}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const headers = auth(owner);
  const joined = await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Charlie"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["One", "Two", "Three"] } });
  const view = async (a) => (await request.get(base, { headers: auth(a) })).json();
  return { owner, base, headers, players: joined.map((j) => j.admission), view };
}

async function openOrganizer(browser, owner) {
  const context = await browser.newContext();
  await context.addInitScript((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), owner);
  const page = await context.newPage();
  await page.goto(`/#/organizer/${owner.game.id}`);
  return { context, page };
}

async function openPlayer(browser, game, access) {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
  await context.addInitScript((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), access);
  const page = await context.newPage();
  await page.goto(`/#/player/${game.owner.game.id}`);
  await expect(page.getByText("Live updates connected", { exact: true })).toBeVisible();
  return { context, page };
}

test("rounds are off by default: nothing new in Hunt or on the board", async ({ browser, request }) => {
  const game = await lobby(request);
  expect((await request.post(`${game.base}/start`, { headers: game.headers })).status()).toBe(200);
  expect((await game.view(game.owner)).round).toBeNull();
  const { context, page } = await openPlayer(browser, game, game.players[0]);
  try {
    await expect(page.getByTestId("round-countdown")).toHaveCount(0);
    await page.goto(`/#/board/${game.owner.game.id}`);
    await expect(page.getByText("Live", { exact: true })).toBeVisible();
    await expect(page.getByTestId("board-round-countdown")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("set up in the start modal, shown to organizer, Hunt and board, changed mid-game, and right after a reload", async ({ browser, request }) => {
  const game = await lobby(request);
  const { context: orgContext, page: org } = await openOrganizer(browser, game.owner);
  try {
    const modal = await openStartModal(org);
    await modal.getByRole("button", { name: "Individual", exact: true }).click();
    await modal.getByText("Game options").click();
    await expect(modal.getByLabel(MINUTES)).toHaveCount(0);
    await modal.getByLabel("Play in rounds").check();
    await expect(modal.getByLabel(MINUTES)).toHaveValue("20");
    await expect(modal.getByLabel("Shuffle everyone’s targets")).toBeChecked();
    await expect(modal.getByLabel("Shuffle everyone’s missions")).not.toBeChecked();
    await modal.getByLabel(MINUTES).fill("0");
    await expect(modal.getByRole("alert")).toContainText("1 to 240");
    await expect(modal.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
    await modal.getByLabel(MINUTES).fill("15");
    await modal.getByRole("button", { name: "Start", exact: true }).click();

    const panel = org.getByRole("region", { name: "Rounds", exact: true });
    await expect(panel.getByRole("heading", { name: "Rounds are running" })).toBeVisible();
    await expect(panel.getByTestId("round-countdown")).toHaveText(/^(00:14:5\d|00:15:00)$/);
    await expect(panel).toContainText("Round 1");
    await expect(panel).toContainText("Changes apply from the next round.");
    expect((await game.view(game.owner)).rounds).toEqual({ minutes: 15, reshuffleTargets: true, reshuffleMissions: false, roulette: false });

    // A player sees the round, and not the settings.
    const player = await game.view(game.players[0]);
    expect(player.round.number).toBe(1);
    expect(player).not.toHaveProperty("rounds");
    const { context: pc, page: hunt } = await openPlayer(browser, game, game.players[0]);
    try {
      await expect(hunt.getByTestId("round-countdown")).toHaveText(/^(00:14:\d\d|00:15:00)$/);
      await expect(hunt.locator(".round-clock")).toContainText("Round 1");

      // Change the length mid-game: it waits for the next round.
      await panel.getByText("Round settings").click();
      await panel.getByLabel(MINUTES).fill("30");
      await panel.getByLabel("Shuffle everyone’s missions").check();
      await expect(panel.getByTestId("round-change-note")).toContainText("next round");
      await panel.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => (await game.view(game.owner)).rounds.minutes).toBe(30);
      expect((await game.view(game.owner)).rounds.reshuffleMissions).toBe(true);
      await expect(panel.getByTestId("round-countdown")).toHaveText(/^(00:14:\d\d|00:15:00)$/); // still the running 15-minute round

      // The lit board shows it too.
      await hunt.goto(`/#/board/${game.owner.game.id}`);
      await expect(hunt.getByTestId("board-round-countdown")).toHaveText(/^(00:14:\d\d|00:15:00)$/);
      await expect(hunt.locator(".board-round")).toContainText("Round 1");
    } finally {
      await pc.close();
    }

    // Reload: the countdown is the server's, not restarted.
    await org.reload();
    const again = org.getByRole("region", { name: "Rounds", exact: true });
    await expect(again.getByTestId("round-countdown")).toHaveText(/^(00:14:\d\d|00:15:00)$/);

    // Turn rounds off, then on again from the panel.
    await again.getByText("Round settings").click();
    await again.getByLabel("Play in rounds").uncheck();
    await again.getByRole("button", { name: "Turn off rounds" }).click();
    await expect(org.getByRole("heading", { name: "Rounds are off" })).toBeVisible();
    expect((await game.view(game.players[0])).round).toBeNull();
    await org.getByLabel("Play in rounds").check();
    await org.getByRole("button", { name: "Turn on rounds" }).click();
    await expect(org.getByRole("heading", { name: "Rounds are running" })).toBeVisible();
    expect((await game.view(game.players[0])).round.number).toBe(2); // the number never goes back
  } finally {
    await orgContext.close();
  }
});

test("a real round ends by itself: Hunt updates live and a pending report and the banner vanish", async ({ browser, request }) => {
  test.setTimeout(150000);
  const game = await lobby(request);
  const set = await request.put(`${game.base}/rounds`, { headers: game.headers, data: { minutes: 1, reshuffleTargets: true, reshuffleMissions: false } });
  expect(set.ok()).toBe(true);
  expect((await request.post(`${game.base}/start`, { headers: game.headers })).status()).toBe(200);
  const killer = game.players[0];
  const victimId = (await game.view(killer)).me.victim.id;
  const victim = game.players.find((p) => p.game.me.id === victimId);
  await request.post(`${game.base}/eliminations`, { headers: auth(killer), data: { victimId } });

  const { context, page } = await openPlayer(browser, game, victim);
  try {
    await expect(page.getByText("Were you eliminated?")).toBeVisible();
    await expect(page.locator(".round-clock")).toContainText("Round 1");
    // Nobody presses anything: about a minute later it is round 2 and the report is gone.
    await expect(page.locator(".round-clock")).toContainText("Round 2", { timeout: 100000 });
    await expect(page.getByText("Were you eliminated?")).toHaveCount(0);
    const view = await game.view(victim);
    expect(view.eliminations.every((e) => e.status !== "pending")).toBe(true);
    expect(view.me.status).toBe("active");
  } finally {
    await context.close();
  }
});
