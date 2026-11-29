import { test, expect } from "@playwright/test";

const auth = (token) => ({ Authorization: `Bearer ${token}` });
async function createGame(request) {
  const response = await request.post("/api/games", { data: { name: `Self join ${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } });
  expect(response.status()).toBe(201);
  return response.json();
}
async function submitJoin(page, invitation, name, { link = false } = {}) {
  await page.goto(link ? `/#/join/${invitation}` : "/#/player");
  if (link) await expect(page.getByLabel("Lobby code", { exact: true })).toHaveValue(invitation);
  else await page.getByLabel("Lobby code", { exact: true }).fill(invitation);
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Join game", exact: true }).click();
}
async function readCode(page) {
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
    const code = await readCode(page);
    expect(code).toHaveLength(8);
    expect(await storage(page)).not.toContain(code);
    await expect(page.getByRole("button", { name: "Copy recovery code" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`self-join-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Continue to game", exact: true }).click();
    await expect(page.getByText("Playing as New player", { exact: true })).toBeVisible();
    await expect(page.locator(".join-recovery-code")).toHaveCount(0);
    expect(await storage(page)).not.toContain(code);
    expect(messages.join("\n")).not.toContain(code);
    expect((await roster(request, owner)).players.map((p) => p.name)).toEqual(["New player"]);
    await page.reload();
    await expect(page.getByText("Playing as New player", { exact: true })).toBeVisible();
    await expect(page.locator(".join-recovery-code")).toHaveCount(0);
  });
}

test("shared link prefills the lobby; a name never reclaims another player", async ({ page, request }) => {
  const owner = await createGame(request);
  const registered = await request.post("/api/join", { data: { invitationCode: owner.game.invitationCode, name: "Alice" } });
  expect(registered.status()).toBe(201);
  await submitJoin(page, owner.game.invitationCode, " alice ", { link: true });
  await expect(page.getByRole("alert")).toContainText("already taken");
  await expect(page.getByRole("alert")).toContainText("cannot reclaim");
  expect((await roster(request, owner)).players).toHaveLength(1);
  await page.getByLabel("Display name", { exact: true }).fill("Bob");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await readCode(page);
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Bob", { exact: true })).toBeVisible();
});

test("a remembered shared link resumes through session exchange before bearer join", async ({ page, request }) => {
  const owner = await createGame(request);
  await submitJoin(page, owner.game.invitationCode, "Alice");
  const recoveryCode = await readCode(page);
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Alice", { exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  const calls = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && (path.endsWith("/session") || path === "/api/join")) calls.push({ path, bearer: !!req.headers().authorization });
  });
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await expect(page.getByLabel("Display name", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Alice", { exact: true })).toBeVisible();
  expect(calls).toEqual([{ path: `/api/games/${owner.game.id}/session`, bearer: false }, { path: "/api/join", bearer: true }]);
  expect((await roster(request, owner)).players).toHaveLength(1);
  expect(await storage(page)).not.toContain(recoveryCode);
  await expect(page.locator(".join-recovery-code")).toHaveCount(0);
});

test("lost-cookie recovery returns the same player in an ended game", async ({ page, request, context }) => {
  const owner = await createGame(request);
  await submitJoin(page, owner.game.invitationCode, "Alice", { link: true });
  const code = await readCode(page);
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByText("Playing as Alice", { exact: true })).toBeVisible();
  const before = (await roster(request, owner)).players[0].id;
  await context.clearCookies();
  await page.evaluate(() => sessionStorage.clear());
  expect((await request.post(`/api/games/${owner.game.id}/end`, { headers: auth(owner.token) })).status()).toBe(200);
  await page.goto(`/#/join/${owner.game.invitationCode}`);
  await page.getByRole("button", { name: "Continue to game", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("remembered sign-in has ended");
  await page.getByLabel("Game invitation code", { exact: true }).fill(owner.game.invitationCode);
  await page.getByLabel("Your private player code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Enter game" }).click();
  await expect(page.getByText("Playing as Alice", { exact: true })).toBeVisible();
  await expect(page.getByText("Game ended", { exact: true })).toBeVisible();
  const after = await roster(request, owner);
  expect(after.players.map((player) => player.id)).toEqual([before]);
  expect(await storage(page)).not.toContain(code);
});

test("join failures preserve recovery and uncertain responses explain safe retry", async ({ page }) => {
  await page.goto("/#/join/TEST2345");
  await page.getByLabel("Display name", { exact: true }).fill("Alice");
  const cases = [
    [409, { code: "lobby_closed", error: "Closed" }, "closed to new players"],
    [404, { error: "Not found" }, "Check the lobby code"],
    [429, { error: "Limited" }, "Too many attempts"],
    [503, { error: "Unavailable" }, "could not confirm whether registration finished"],
  ];
  for (const [status, body, message] of cases) {
    await page.route("**/api/join", (route) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }));
    await page.getByRole("button", { name: "Join game", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.getByRole("button", { name: "Enter game" })).toBeEnabled();
    await page.unroute("**/api/join");
  }
  await page.route("**/api/join", (route) => route.abort());
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("could not confirm whether registration finished");
});

test("incomplete registration preserves its one-time recovery code without logging or storing it", async ({ page }) => {
  const code = "SECRET42";
  await page.route("**/api/join", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "registration_incomplete", recoveryCode: code, error: "Signing in did not finish." }) }));
  await submitJoin(page, "TEST2345", "Alice", { link: true });
  expect(await readCode(page)).toBe(code);
  expect(await storage(page)).not.toContain(code);
  await page.getByRole("button", { name: "I saved it; recover my player" }).click();
  await expect(page.getByRole("alert")).toContainText("recovery form below");
  await expect(page.locator(".join-recovery-code")).toHaveCount(0);
  await expect(page.getByLabel("Your private player code")).toBeVisible();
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
  await page.goto("/#/join/TEST2345");
  await page.getByLabel("Display name", { exact: true }).fill("Alice");
  await page.getByRole("button", { name: "Join game", exact: true }).click();
  await expect(page.getByRole("button", { name: "Joining" })).toBeDisabled();
  await expect(page.getByRole("form", { name: "Join a game" })).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => calls).toBe(1);
  release();
  await expect(page.getByRole("alert")).toContainText("Too many attempts");
});