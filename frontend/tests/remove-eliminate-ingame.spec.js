import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";

// #167: during an active game the organizer can Remove (withdrawn) or Eliminate
// (eliminated) any living player. Neither credits a kill: the hunter inherits
// the victim and mission and gets the reroll notice, the affected player sees an
// organizer notice in their own view only, and results and recap never name a killer.

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function startGame(request, names) {
  const owner = await (await request.post("/api/games", { data: { name: `Exit ${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const joined = await selfJoinPlayers(request, owner.game.invitationCode, names);
  expect((await request.post(`${base}/missions`, { headers: auth(owner.token), data: { texts: ["Say pineapple.", "Take a selfie.", "Get a high-five."] } })).status()).toBe(201);
  expect((await request.post(`${base}/start`, { headers: auth(owner.token) })).status()).toBe(200);
  return { owner, base, joined };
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

async function openPlayer(page, owner, admission) {
  await page.goto("/");
  await page.evaluate((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), admission);
  await page.goto(`/#/player/${owner.game.id}`);
  await page.reload();
}

const rosterRow = (page, name) => page.getByRole("row").filter({ has: page.locator("strong", { hasText: name }) });

test("organizer removes and eliminates players in an active game with the right notices and no kill", async ({ browser, request }) => {
  const { owner, base, joined } = await startGame(request, ["Alice", "Bob", "Charlie", "Diana", "Eve", "Frank"]);
  const players = (await (await request.get(base, { headers: auth(owner.token) })).json()).players;
  const removed = players[0];
  const hunterOfRemoved = players.find((p) => p.victim.id === removed.id);
  const eliminated = players.find((p) => ![removed.id, hunterOfRemoved.id, removed.victim.id].includes(p.id));
  const admissionOf = (id) => joined.find((p) => p.id === id).admission;

  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    const organizer = await context.newPage();
    await openOrganizer(organizer, owner);
    // Phone width: both buttons fit without sideways scrolling of the page.
    expect(await organizer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    const removedPage = await context.newPage();
    await openPlayer(removedPage, owner, admissionOf(removed.id));
    await expect(removedPage.getByRole("heading", { name: "Your victim" }).first()).toBeVisible();
    const hunterPage = await context.newPage();
    await openPlayer(hunterPage, owner, admissionOf(hunterOfRemoved.id));
    await expect(hunterPage.getByTestId("reroll-notice")).toHaveCount(0);

    // The dialog spells out the consequence; cancelling changes nothing.
    const messages = [];
    organizer.once("dialog", (d) => { messages.push(d.message()); d.dismiss(); });
    await rosterRow(organizer, removed.name).getByRole("button", { name: `Remove ${removed.name}` }).click();
    expect(messages[0]).toContain(`${removed.name} leaves the game; their hunter gets a new target and mission. No kill is counted. This cannot be undone.`);
    await expect(rosterRow(organizer, removed.name)).toContainText("Active");

    organizer.once("dialog", (d) => d.accept());
    await rosterRow(organizer, removed.name).getByRole("button", { name: `Remove ${removed.name}` }).click();
    await expect(rosterRow(organizer, removed.name)).toContainText("Withdrawn");
    await expect(rosterRow(organizer, removed.name).getByRole("button", { name: /^(Remove|Eliminate) / })).toHaveCount(0);

    organizer.once("dialog", (d) => {
      expect(d.message()).toContain(`${eliminated.name} leaves the game; their hunter gets a new target and mission. No kill is counted.`);
      d.accept();
    });
    await rosterRow(organizer, eliminated.name).getByRole("button", { name: `Eliminate ${eliminated.name}` }).click();
    await expect(rosterRow(organizer, eliminated.name)).toContainText("Eliminated");

    // The affected players see an organizer notice; the hunter sees the reroll notice.
    await expect(removedPage.getByRole("heading", { name: "The organizer removed you from the game." })).toBeVisible();
    const eliminatedPage = await context.newPage();
    await openPlayer(eliminatedPage, owner, admissionOf(eliminated.id));
    await expect(eliminatedPage.getByRole("heading", { name: "The organizer eliminated you." })).toBeVisible();
    await expect(hunterPage.getByTestId("reroll-notice")).toBeVisible();

    // The hunter inherited the victim; nobody was credited with a kill.
    const after = (await (await request.get(base, { headers: auth(owner.token) })).json()).players;
    expect(after.find((p) => p.id === hunterOfRemoved.id).victim.id).toBe(removed.victim.id);
    expect(after.find((p) => p.id === removed.id).status).toBe("withdrawn");
    expect(after.find((p) => p.id === eliminated.id).status).toBe("eliminated");
    expect(JSON.stringify(after)).not.toContain("ConfirmedKills");

    // Only the affected player sees the organizer marker; others see just the board status.
    for (const { id, admission } of joined) {
      const me = (await (await request.get(base, { headers: auth(admission.token) })).json()).me;
      expect(Boolean(me.removedByOrganizer)).toBe(id === removed.id || id === eliminated.id);
      expect(me.elimination ?? null).toBeNull();
    }
  } finally {
    await context.close();
  }
});

test("removing and eliminating down to one survivor ends the game; results and recap never name a killer", async ({ page, request }) => {
  const { owner, base, joined } = await startGame(request, ["Gina", "Hugo", "Iris"]);
  const players = (await (await request.get(base, { headers: auth(owner.token) })).json()).players;
  const [first, second, survivor] = players;

  expect((await request.delete(`${base}/players/${first.id}`, { headers: auth(owner.token) })).status()).toBe(204);
  expect((await request.delete(`${base}/players/${first.id}`, { headers: auth(owner.token) })).status()).toBe(409); // already out
  expect((await request.post(`${base}/players/${second.id}/eliminate`, { headers: auth(joined[0].admission.token) })).status()).toBe(403);
  expect((await request.post(`${base}/players/nobody/eliminate`, { headers: auth(owner.token) })).status()).toBe(404);
  expect((await request.post(`${base}/players/${second.id}/eliminate`, { headers: auth(owner.token) })).status()).toBe(204);

  const game = await (await request.get(base, { headers: auth(owner.token) })).json();
  expect(game.status).toBe("ended");
  expect(game.winnerId).toBe(survivor.id);
  // An ended game stays 409 for both actions.
  expect((await request.delete(`${base}/players/${survivor.id}`, { headers: auth(owner.token) })).status()).toBe(409);
  expect((await request.post(`${base}/players/${survivor.id}/eliminate`, { headers: auth(owner.token) })).status()).toBe(409);

  // Kill counts are unchanged (zero) and the recap labels the organizer's actions.
  const result = await (await request.get(`${base}/result`, { headers: auth(owner.token) })).json();
  expect(result.standings.every((s) => s.kills === 0)).toBe(true);
  const recap = await (await request.get(`/api/board/${owner.game.id}/recap`)).json();
  expect(recap.summary.eliminations).toBe(0);
  expect(recap.awards.firstElimination).toBeNull();
  expect(recap.timeline.map((e) => [e.name, e.event, e.byOrganizer]).sort()).toEqual(
    [[first.name, "withdrew", true], [second.name, "eliminated", true]].sort(),
  );
  expect(JSON.stringify(recap)).not.toMatch(/killer|eliminatedBy/i);

  await page.goto(`/#/board/${owner.game.id}`);
  const timeline = page.locator(".recap-timeline");
  await expect(timeline).toContainText("Eliminated by the organizer");
  await expect(timeline).toContainText("Left the game");
});
