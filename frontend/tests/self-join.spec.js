import { fillName, splitFixtureName, openJoinStep2, waitForJoinStep2, stubLobby, readRecoveryCode as readCode, acknowledgeRecovery, recoveryModal } from "./helpers/selfJoin.js";
import { test, expect } from "@playwright/test";

const auth = (token) => ({ Authorization: `Bearer ${token}` });
async function createGame(request) {
  const response = await request.post("/api/games", { data: { name: `Self join ${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } });
  expect(response.status()).toBe(201);
  return response.json();
}
async function submitJoin(page, invitation, name, { link = false } = {}) {
  if (link) {
    await page.goto(`/#/join/${invitation}`);
    await waitForJoinStep2(page);
  } else await openJoinStep2(page, invitation);
  await fillName(page, name);
  await page.getByRole("button", { name: "Join game", exact: true }).click();
}
// The inline fallback on the join page, shown only when registration committed but sign-in failed.
async function readInlineCode(page) {
  await expect(page.getByRole("heading", { name: "Save your recovery code", exact: true })).toBeVisible();
  return page.locator(".join-recovery-code").textContent();
}
async function storage(page) {
  return page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, hash: location.hash }));
}
async function roster(request, owner) {
  return (await request.get(`/api/games/${owner.game.id}`, { headers: auth(owner.token) })).json();
}

for (const width of [390, 1280]) {
  test(`manual join shows the code once and fits a ${width}px viewport`, async ({ page, request }, testInfo) => {
    const owner = await createGame(request);
    const messages = [];
    page.on("console", (message) => messages.push(message.text()));
    await page.setViewportSize({ width, height: 844 });
    await submitJoin(page, owner.game.invitationCode, "New player");
    // One tap on Join game lands in the lobby with the recovery modal already open.
    const code = await readCode(page);
    expect(code).toHaveLength(8);
    await expect(page).toHaveURL(new RegExp(`#/player/${owner.game.id}$`));
    await expect(page.getByText("Playing as New player", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to game" })).toHaveCount(0);
    await expect(page.locator(".join-recovery-code")).toHaveCount(0);
    // Plaintext lives in sessionStorage (this tab) only until acknowledged, never in localStorage.
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(code);
    expect(await page.evaluate((id) => sessionStorage.getItem(`elimin8.recovery.${id}`), owner.game.id)).toBe(code);
    await expect(recoveryModal(page).getByRole("button", { name: "Copy", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`self-join-${width}.png`), fullPage: true });
    // Not dismissible by Esc or by clicking the backdrop.
    await page.keyboard.press("Escape");
    await expect(recoveryModal(page)).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(recoveryModal(page)).toBeVisible();
    // A reload before acknowledging shows it again, with the same code.
    await page.reload();
    expect(await readCode(page)).toBe(code);
    await acknowledgeRecovery(page);
    expect(await storage(page)).not.toContain(code);
    expect(messages.join("\n")).not.toContain(code);
    expect((await roster(request, owner)).players.map((p) => p.name)).toEqual(["New player"]);
    // ...and a reload after acknowledging does not.
    await page.reload();
    await expect(page.getByText("Playing as New player", { exact: true })).toBeVisible();
    await expect(recoveryModal(page)).toHaveCount(0);
  });
}

test("the recovery modal's Copy puts only the private code on the clipboard, never the lobby code (#150)", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const owner = await createGame(request);
  await page.setViewportSize({ width: 360, height: 800 });
  await submitJoin(page, owner.game.invitationCode, "Copier");
  const code = await readCode(page);
  await recoveryModal(page).getByRole("button", { name: "Copy", exact: true }).click();
  await expect(recoveryModal(page).getByText("Copied", { exact: true })).toBeVisible();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain(code);
  expect(clip).not.toContain(owner.game.invitationCode);
  await expect(page.locator("body")).not.toContainText(owner.game.invitationCode);
  // Reachable at phone width: both buttons stay on screen.
  await expect(recoveryModal(page).getByRole("button", { name: "I’ve saved it" })).toBeInViewport();
});

test("shared link prefills the lobby; a name never reclaims another player", async ({ page, request }) => {
  const owner = await createGame(request);
  const registered = await request.post("/api/join", { data: { invitationCode: owner.game.invitationCode, ...splitFixtureName("Alice") } });
  expect(registered.status()).toBe(201);
  await submitJoin(page, owner.game.invitationCode, " alice ", { link: true });
  await expect(page.getByRole("alert")).toContainText("already taken");
  await expect(page.getByRole("alert")).toContainText("cannot reclaim");
  expect((await roster(request, owner)).players).toHaveLength(1);
  await fillName(page, "Bob");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await readCode(page);
  await acknowledgeRecovery(page);
  await expect(page.getByText("Playing as Bob Tester", { exact: true })).toBeVisible();
});

test("a remembered shared link resumes through session exchange before bearer join", async ({ page, request }) => {
  const owner = await createGame(request);
  await submitJoin(page, owner.game.invitationCode, "Alice");
  const recoveryCode = await readCode(page);
  await acknowledgeRecovery(page);
  await expect(page.getByText("Playing as Alice Tester", { exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  const calls = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && (path.endsWith("/session") || path === "/api/join")) calls.push({ path, bearer: !!req.headers().authorization });
  });
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByLabel("First name", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Alice Tester", { exact: true })).toBeVisible();
  expect(calls).toEqual([{ path: `/api/games/${owner.game.id}/session`, bearer: false }, { path: "/api/join", bearer: true }]);
  expect((await roster(request, owner)).players).toHaveLength(1);
  expect(await storage(page)).not.toContain(recoveryCode);
  await expect(page.locator(".join-recovery-code")).toHaveCount(0);
});

test("lost-cookie recovery returns the same player in an ended game", async ({ page, request, context }) => {
  const owner = await createGame(request);
  await submitJoin(page, owner.game.invitationCode, "Alice", { link: true });
  const code = await readCode(page);
  await acknowledgeRecovery(page);
  await expect(page.getByText("Playing as Alice Tester", { exact: true })).toBeVisible();
  const before = (await roster(request, owner)).players[0].id;
  await context.clearCookies();
  await page.evaluate(() => sessionStorage.clear());
  expect((await request.post(`/api/games/${owner.game.id}/end`, { headers: auth(owner.token) })).status()).toBe(200);
  // An ended game no longer takes the join page: it points a returning player to the return page.
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByRole("heading", { name: "Can’t open this lobby" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Return to your game/ })).toHaveAttribute("href", "#/return");
  // The remembered game asks for the private code once the cookie is gone.
  await page.goto(`/#/player/${owner.game.id}`);
  await page.reload(); // the app still holds the old admission in memory until it reloads
  await expect(page.getByRole("heading", { name: "Sign in again to continue" })).toBeVisible();
  await page.getByLabel("Your private player code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Enter game" }).click();
  await expect(page.getByText("Playing as Alice Tester", { exact: true })).toBeVisible();
  await expect(page.getByText("Game ended", { exact: true })).toBeVisible();
  const after = await roster(request, owner);
  expect(after.players.map((player) => player.id)).toEqual([before]);
  expect(await storage(page)).not.toContain(code);
});

test("join failures preserve recovery and uncertain responses explain safe retry", async ({ page }) => {
  await stubLobby(page);
  await page.goto("/#/join/TEST2345");
  await waitForJoinStep2(page);
  await fillName(page, "Alice");
  const cases = [
    [409, { code: "lobby_closed", error: "Closed" }, "closed to new players"],
    [404, { error: "Not found" }, "couldn’t find that lobby"],
    [400, { error: "Invalid" }, "first and last name are filled in"],
    [429, { error: "Limited" }, "Too many attempts"],
    [503, { error: "Unavailable" }, "could not confirm whether registration finished"],
  ];
  for (const [status, body, message] of cases) {
    await page.route("**/api/join", (route) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }));
    await page.getByRole("button", { name: "Join game", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.getByRole("button", { name: "Join game", exact: true })).toBeEnabled();
    await page.unroute("**/api/join");
  }
  await page.route("**/api/join", (route) => route.abort());
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("could not confirm whether registration finished");
});

test("incomplete registration preserves its one-time recovery code without logging or storing it", async ({ page }) => {
  const code = "SECRET42";
  await page.route("**/api/join", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "registration_incomplete", recoveryCode: code, error: "Signing in did not finish." }) }));
  await stubLobby(page);
  await submitJoin(page, "TEST2345", "Alice", { link: true });
  expect(await readInlineCode(page)).toBe(code);
  expect(await storage(page)).not.toContain(code);
  await page.getByRole("button", { name: "I saved it; recover my player" }).click();
  await expect(page.getByRole("alert")).toContainText("return as the same player");
  await expect(page.locator(".join-recovery-code")).toHaveCount(0);
  // The private-code form is not on the join pages any more; a link leads to it.
  await expect(page.getByRole("link", { name: /Return with your private code/ })).toHaveAttribute("href", "#/return");
  await expect(page.getByLabel("Your private player code")).toHaveCount(0);
});

test("a busy registration cannot be submitted twice", async ({ page }) => {
  let calls = 0;
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/join", async (route) => {
    calls++;
    await pending;
    await route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "Wait" }) });
  });
  await stubLobby(page);
  await page.goto("/#/join/TEST2345");
  await waitForJoinStep2(page);
  await fillName(page, "Alice");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("button", { name: "Joining" })).toBeDisabled();
  await expect(page.getByRole("form", { name: "Join a game" })).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => calls).toBe(1);
  release();
  await expect(page.getByRole("alert")).toContainText("Too many attempts");
});

// ---- One-screen join: optional photo (#124) ----

async function makeJpeg(page) {
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#3c6";
    ctx.fillRect(0, 0, 400, 300);
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(url.split(",")[1], "base64");
}
// The lobby no longer nags for a photo (#146); this text must never appear.
const nag = (page) => page.getByText("Add a photo so your hunter can find you", { exact: true });

for (const link of [false, true]) {
  test(`one-screen join ${link ? "via #/join/<code>" : "via code entry"} with a photo uploads it before the lobby`, async ({ page, request }) => {
    const owner = await createGame(request);
    await page.setViewportSize({ width: 360, height: 800 });
    const puts = [];
    page.on("request", (req) => { if (req.method() === "PUT" && req.url().endsWith("/photo")) puts.push(req.url()); });
    if (link) {
      await page.goto(`/#/join/${owner.game.invitationCode}`);
      await waitForJoinStep2(page, owner.game.name);
    } else await openJoinStep2(page, owner.game.invitationCode, owner.game.name);
    await fillName(page, "Photo person");
    await page.getByTestId("join-photo-gallery").setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page) });
    await expect(page.getByRole("img", { name: "Preview of your photo" })).toBeVisible();
    await page.getByRole("button", { name: "Join game", exact: true }).click();
    // The photo is uploaded before landing in the lobby, where the recovery modal waits.
    await readCode(page);
    expect(puts).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await acknowledgeRecovery(page);
    await expect(page.getByText("Playing as Photo person", { exact: true })).toBeVisible();
    await expect(nag(page)).toHaveCount(0);
    const players = (await roster(request, owner)).players;
    expect(players).toHaveLength(1);
    expect(players[0].photoUrl).toBeTruthy();
  });
}

test("one-screen join without a photo enters the lobby with no nag, and a photo can still be added", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.setViewportSize({ width: 360, height: 800 });
  await submitJoin(page, owner.game.invitationCode, "No photo", { link: true });
  await readCode(page);
  await acknowledgeRecovery(page);
  await expect(page.getByText("Playing as No photo", { exact: true })).toBeVisible();
  await expect(nag(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Your photo" })).toBeVisible();
  await page.getByTestId("photo-gallery").setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page) });
  await page.getByRole("button", { name: "Use this photo" }).click();
  await expect(nag(page)).toHaveCount(0);
});

test("a failed photo upload keeps the registration and the lobby offers a retry", async ({ page, request }) => {
  const owner = await createGame(request);
  await page.route("**/api/games/*/players/*/photo", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Storage down" }) })
      : route.fallback());
  await openJoinStep2(page, owner.game.invitationCode);
  await fillName(page, "Retry person");
  await page.getByTestId("join-photo-gallery").setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page) });
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(recoveryModal(page)).toBeVisible();
  await expect(recoveryModal(page).getByRole("alert")).toContainText("Your photo did not upload");
  await acknowledgeRecovery(page);
  await expect(page.getByText("Playing as Retry person", { exact: true })).toBeVisible();
  await expect(nag(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Your photo" })).toBeVisible();
  expect((await roster(request, owner)).players).toHaveLength(1);
});