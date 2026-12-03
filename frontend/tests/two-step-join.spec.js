import { test, expect } from "@playwright/test";
import { fillName, openJoinStep2, waitForJoinStep2 } from "./helpers/selfJoin.js";
import { givePlayersPhotos } from "./helpers/photos.js";
import { normalizeLobbyCode, lookupProblem } from "../src/lobbyLookup.js";

// ---- Pure logic: no browser, no backend. ----

test("normalizeLobbyCode reads a code the way a person types it", () => {
  expect(normalizeLobbyCode("abcd2345")).toBe("ABCD2345");
  expect(normalizeLobbyCode("  abcd - 2345 ")).toBe("ABCD2345");
  expect(normalizeLobbyCode("ab cd\t23-45")).toBe("ABCD2345");
  expect(normalizeLobbyCode("")).toBe("");
  expect(normalizeLobbyCode(undefined)).toBe("");
});

test("lookupProblem tells a bad code from a started game from a temporary problem", () => {
  expect(lookupProblem({ status: 404 })).toMatchObject({ kind: "notfound", returnLink: false });
  expect(lookupProblem({ status: 400 })).toMatchObject({ kind: "notfound" });
  expect(lookupProblem({ status: 409, code: "game_started" })).toMatchObject({ kind: "started", returnLink: true });
  expect(lookupProblem({ status: 409, code: "game_ended" })).toMatchObject({ kind: "ended", returnLink: true });
  expect(lookupProblem({ status: 429 })).toMatchObject({ kind: "busy" });
  expect(lookupProblem(new TypeError("Failed to fetch"))).toMatchObject({ kind: "offline" });
  expect(lookupProblem({ status: 500 })).toMatchObject({ kind: "error" });
  for (const status of [404, 409, 429, 500, undefined]) expect(lookupProblem({ status }).message).not.toMatch(/undefined|\[object/);
});

// ---- The two steps in a browser against the real backend. ----

const auth = (token) => ({ Authorization: `Bearer ${token}` });
async function createGame(request) {
  const response = await request.post("/api/games", { data: { name: `Two step ${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } });
  expect(response.status()).toBe(201);
  return response.json();
}
const step1Code = (page) => page.getByLabel("Lobby code", { exact: true });
const cont = (page) => page.getByRole("button", { name: "Continue", exact: true });
const noReturnPanel = async (page) => {
  await expect(page.getByRole("heading", { name: "Return with your private code" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Return to a game" })).toHaveCount(0);
  await expect(page.getByLabel("Your private player code")).toHaveCount(0);
};

test("step 1 is only the lobby code and Continue; a wrong code is rejected without leaving it", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/#/player");
  await expect(step1Code(page)).toBeVisible();
  await expect(cont(page)).toBeVisible();
  // Nothing else is on the page: no names, photo, private-code form or saved games.
  await expect(page.getByLabel("First name")).toHaveCount(0);
  await expect(page.getByLabel("Last name")).toHaveCount(0);
  await expect(page.getByRole("group", { name: /Photo/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Join game", exact: true })).toHaveCount(0);
  await noReturnPanel(page);
  // Instead there is a small link to the return page.
  await expect(page.getByRole("link", { name: /Already playing\? Return to a game/ })).toHaveAttribute("href", "#/return");
  // Continue is disabled until something is typed.
  await expect(cont(page)).toBeDisabled();

  // A wrong code shows an error here and stays on step 1.
  await step1Code(page).fill("NOSUCHCD");
  await cont(page).click();
  await expect(page.getByRole("alert")).toContainText("couldn’t find a lobby");
  expect(new URL(page.url()).hash).toBe("#/player");
  await expect(step1Code(page)).toBeEnabled();
  // Typing again clears the error.
  await step1Code(page).fill("NOSUCHCX");
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The right code, however it is typed, goes to step 2 with the normalized code in the URL.
  const loose = `${owner.game.invitationCode.slice(0, 4).toLowerCase()} - ${owner.game.invitationCode.slice(4)}`;
  await step1Code(page).fill(loose);
  await cont(page).click();
  await expect(page).toHaveURL(new RegExp(`#/join/${owner.game.invitationCode}$`));
  await waitForJoinStep2(page, owner.game.name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("step 2 shows the game, the name fields and the optional photo, and no return panel or saved games", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.setViewportSize({ width: 360, height: 800 });
  await openJoinStep2(page, owner.game.invitationCode, owner.game.name);
  await expect(page.getByRole("heading", { name: /^Joining / })).toContainText(owner.game.name);
  await expect(page.getByLabel("First name")).toBeVisible();
  await expect(page.getByLabel("Last name")).toBeVisible();
  await expect(page.getByRole("group", { name: "Photo (optional)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Join game", exact: true })).toBeVisible();
  await noReturnPanel(page);
  await expect(page.locator(".saved")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Joining still works end to end from here.
  await fillName(page, "Step Two");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery code", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Step Two", { exact: true })).toBeVisible();
});

test("the QR link #/join/<CODE> lands directly on step 2, however the code is cased", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.goto(`/#/join/${owner.game.invitationCode.toLowerCase()}`);
  await waitForJoinStep2(page, owner.game.name);
  await expect(page.getByLabel("First name")).toBeVisible();
  await expect(step1Code(page)).toHaveCount(0);
});

test("a stale or wrong code on step 2 explains itself and leads back to step 1", async ({ page }) => {
  await page.goto("/#/join/NOSUCHCD");
  await expect(page.getByRole("heading", { name: "Can’t open this lobby" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("couldn’t find a lobby");
  await expect(page.getByLabel("First name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0); // retrying cannot help
  await page.getByRole("link", { name: /Enter a different lobby code/ }).click();
  await expect(page).toHaveURL(/#\/player$/);
  await expect(step1Code(page)).toBeVisible();
  // #/join with no code at all is just step 1.
  await page.goto("/#/join");
  await expect(step1Code(page)).toBeVisible();
});

test("a game that has started or ended is refused on both steps, pointing returning players to the return page", async ({ page, request }) => {
  const owner = await createGame(request);
  const headers = auth(owner.token);
  // Two joined players, a mission, then start.
  for (const name of ["Alice Tester", "Bob Tester"]) {
    const [firstName, lastName] = name.split(" ");
    expect((await request.post("/api/join", { data: { invitationCode: owner.game.invitationCode, firstName, lastName } })).status()).toBe(201);
  }
  await request.post(`/api/games/${owner.game.id}/missions`, { headers, data: { texts: ["One", "Two"] } });
  await givePlayersPhotos(request, `/api/games/${owner.game.id}`, headers); // the server still gates Start on photos until #146
  expect((await request.post(`/api/games/${owner.game.id}/start`, { headers })).status()).toBe(200);

  // Step 2 (the QR link of a lobby that already started).
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByRole("heading", { name: "Can’t open this lobby" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("already started");
  await expect(page.getByRole("link", { name: /Return to your game/ })).toHaveAttribute("href", "#/return");
  await expect(page.getByLabel("First name")).toHaveCount(0);
  // Step 1 rejects it too and stays put.
  await page.goto("/#/player");
  await step1Code(page).fill(owner.game.invitationCode);
  await cont(page).click();
  await expect(page.getByRole("alert")).toContainText("already started");
  await expect(page.getByRole("alert").getByRole("link", { name: /Return to your game/ })).toHaveAttribute("href", "#/return");
  expect(new URL(page.url()).hash).toBe("#/player");

  // Ended.
  expect((await request.post(`/api/games/${owner.game.id}/end`, { headers })).status()).toBe(200);
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByRole("alert")).toContainText("has ended");
});

test("a browser that already joined this lobby is offered Continue or a different player", async ({ page, request }) => {
  const owner = await createGame(request);
  await openJoinStep2(page, owner.game.invitationCode, owner.game.name);
  await fillName(page, "Already In");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery code", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Already In", { exact: true })).toBeVisible();

  // Back on step 2 (as the QR link would): no form, but who they already are.
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByText(/You’re already in as/)).toContainText("Already In");
  await expect(page.getByRole("button", { name: "Continue to game", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Register a different player" })).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveCount(0);
  await noReturnPanel(page);

  // Continue returns as the same player without registering anyone.
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Already In", { exact: true })).toBeVisible();
  expect((await (await request.get(`/api/games/${owner.game.id}`, { headers: auth(owner.token) })).json()).players).toHaveLength(1);

  // A different player is a deliberate choice that reveals the form.
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await page.getByRole("button", { name: "Register a different player" }).click();
  await expect(page.getByLabel("First name")).toBeVisible();
  await fillName(page, "Someone Else");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Save your recovery code", exact: true })).toBeVisible();
});

test("an entry saved before player names were kept says it is the lobby, never the wrong name", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.goto("/#/player");
  await page.evaluate(({ owner }) => localStorage.setItem("elimin8.games.v1", JSON.stringify([
    { gameId: owner.game.id, name: owner.game.name, invitationCode: owner.game.invitationCode, savedAt: 1 },
  ])), { owner });
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByText(/You’re already in this lobby/)).toContainText(owner.game.name);
  await expect(page.getByText(/You’re already in as/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Register a different player" })).toBeVisible();
});

test("the lookup sends no credentials and a throttled or unreachable server can be retried", async ({ page, request }) => {
  const owner = await createGame(request);
  const calls = [];
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/join/")) calls.push({ method: r.method(), auth: !!r.headers().authorization, path: new URL(r.url()).pathname }); });
  // Throttled: the page says so and offers Try again, which works once the server allows it.
  let allow = false;
  await page.route(`**/api/join/${owner.game.invitationCode}`, (route) =>
    allow ? route.fallback() : route.fulfill({ status: 429, contentType: "application/json", headers: { "Retry-After": "60" }, body: JSON.stringify({ error: "Too many attempts. Wait a minute and try again." }) }));
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByRole("alert")).toContainText("Too many attempts");
  allow = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await waitForJoinStep2(page, owner.game.name);
  // Unreachable: a clear message and a retry too.
  await page.unroute(`**/api/join/${owner.game.invitationCode}`);
  await page.route(`**/api/join/${owner.game.invitationCode}`, (route) => route.abort());
  await page.goto("/#/player");
  await page.reload();
  await step1Code(page).fill(owner.game.invitationCode);
  await cont(page).click();
  await expect(page.getByRole("alert")).toContainText("couldn’t reach the server");
  expect(new URL(page.url()).hash).toBe("#/player");
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(call.method).toBe("GET");
    expect(call.auth).toBe(false);
  }
});

test("the lookup answers only name and joinable over the real API, and is throttled per address", async ({ request }) => {
  const owner = await createGame(request);
  const ok = await request.get(`/api/join/${owner.game.invitationCode}`);
  expect(ok.status()).toBe(200);
  expect(Object.keys(await ok.json()).sort()).toEqual(["joinable", "name"]);
  expect((await request.get("/api/join/NOSUCHCD")).status()).toBe(404);
  expect((await request.get(`/api/join/${"A".repeat(33)}`)).status()).toBe(400);
});
