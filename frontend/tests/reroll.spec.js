import { test, expect } from "@playwright/test";
import { selfJoinPlayers } from "./helpers/selfJoin.js";

// #151: the organizer rerolls one player; only that player's chain neighbours
// are affected, the affected player's Hunt shows a dismissible notice, and
// nobody else sees anything.
test("organizer rerolls one player and their Hunt shows a dismissible notice", async ({ browser, request }) => {
  const owner = await (await request.post("/api/games", { data: { name: `Reroll ${Date.now()}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  const joined = await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Charlie", "Diana", "Eve", "Frank"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple.", "Take a selfie.", "Get a high-five."] } });
  expect((await request.post(`${base}/start`, { headers })).status()).toBe(200);

  const before = (await (await request.get(base, { headers })).json()).players;
  const x = before[0];
  const hunter = before.find((p) => p.victim?.id === x.id);

  const organizer = await browser.newPage();
  await organizer.goto("/");
  await organizer.evaluate((admission) => {
    const { token, expiresAt, role, clientPrefix, topic, game } = admission;
    sessionStorage.setItem("elimin8.access.v1", JSON.stringify([{ token, expiresAt, role, clientPrefix, topic, game }]));
  }, owner);
  await organizer.goto(`/#/organizer/${owner.game.id}`);
  await organizer.reload();

  const playerPage = await browser.newPage();
  const admission = joined.find((p) => p.admission.game.me.id === x.id).admission;
  await playerPage.goto("/");
  await playerPage.evaluate((a) => sessionStorage.setItem("elimin8.access.v1", JSON.stringify([a])), admission);
  await playerPage.goto(`/#/player/${owner.game.id}`);
  await playerPage.reload();
  await expect(playerPage.getByRole("heading", { name: "The game is on" })).toBeVisible();
  await expect(playerPage.getByTestId("reroll-notice")).toHaveCount(0);

  organizer.once("dialog", (dialog) => {
    expect(dialog.message()).toContain(`${x.name} gets a new target and mission`);
    dialog.accept();
  });
  await organizer.getByRole("row").filter({ has: organizer.locator("strong", { hasText: x.name }) }).getByRole("button", { name: "Reroll", exact: true }).click();

  const notice = playerPage.getByTestId("reroll-notice");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("The organizer gave you a new target or mission");

  const after = (await (await request.get(base, { headers })).json()).players;
  const changed = after.filter((p, i) => p.victim.id !== before[i].victim.id);
  expect(changed).toHaveLength(3);
  expect(after.find((p) => p.victim.id === x.id).id).toBe(hunter.id);
  expect(after.find((p) => p.id === x.id).victim.id).not.toBe(x.victim.id);

  // Unaffected players get no marker; the notice stays dismissed after reload.
  for (const { admission: a } of joined) {
    const me = (await (await request.get(base, { headers: { Authorization: `Bearer ${a.token}` } })).json()).me;
    const affected = changed.some((p) => p.id === me.id);
    expect(Boolean(me.assignmentChangedAt)).toBe(affected);
  }
  await notice.getByRole("button", { name: "Got it" }).click();
  await expect(notice).toHaveCount(0);
  await playerPage.reload();
  await expect(playerPage.getByRole("heading", { name: "The game is on" })).toBeVisible();
  await expect(playerPage.getByTestId("reroll-notice")).toHaveCount(0);
});

test("reroll is refused with a message while an affected hunter's claim is pending", async ({ request }) => {
  const owner = await (await request.post("/api/games", { data: { name: `Reroll claim ${Date.now()}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const headers = { Authorization: `Bearer ${owner.token}` };
  const joined = await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Charlie", "Diana", "Eve"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["Say pineapple."] } });
  await request.post(`${base}/start`, { headers });
  const players = (await (await request.get(base, { headers })).json()).players;
  const killer = players[0];
  const token = joined.find((p) => p.admission.game.me.id === killer.id).admission.token;
  const report = await request.post(`${base}/eliminations`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { victimId: killer.victim.id },
  });
  expect(report.status()).toBe(201);
  const single = await request.post(`${base}/players/${killer.id}/reroll`, { headers });
  expect(single.status()).toBe(409);
  expect((await single.json()).error).toContain("Wait until");
  const all = await request.post(`${base}/reroll`, { headers });
  expect(all.status()).toBe(409);
  const asPlayer = await request.post(`${base}/reroll`, { headers: { Authorization: `Bearer ${token}` } });
  expect(asPlayer.status()).toBe(403);
});
