import { fillName } from "./helpers/selfJoin.js";
import { test, expect } from "@playwright/test";
import jsQR from "jsqr";
import { readFile } from "node:fs/promises";

async function createLobby(request) {
  const response = await request.post("/api/games", {
    data: { name: `Shared invitation ${Date.now()}-${Math.random()}` },
  });
  expect(response.status()).toBe(201);
  return response.json();
}

async function openOrganizer(page, owner) {
  await page.goto("/");
  await page.evaluate((admission) => {
    const { token, expiresAt, role, clientPrefix, topic, game } = admission;
    sessionStorage.setItem("elimin8.access.v1", JSON.stringify([
      { token, expiresAt, role, clientPrefix, topic, game },
    ]));
  }, owner);
  await page.goto(`/#/organizer/${owner.game.id}`);
  await page.reload(); // Hash navigation alone keeps the app's in-memory admission list.
  await expect(page.getByRole("region", { name: "Invite players" })).toBeVisible();
}

async function decodeQR(page) {
  const raster = await page.getByRole("img", { name: "Scan to join this lobby" }).evaluate(async (svg) => {
    const image = new Image();
    const source = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
    try {
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      // An integer number of pixels per module avoids resampling QR edges.
      canvas.width = canvas.height = svg.viewBox.baseVal.width * 6;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return { width: canvas.width, pixels: Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data) };
    } finally {
      URL.revokeObjectURL(source);
    }
  });
  return jsQR(new Uint8ClampedArray(raster.pixels), raster.width, raster.width)?.data;
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
  test(`shared lobby invitation decodes and joins at ${viewport.width}px`, async ({ page, request, browser, baseURL }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (value) => { window.copiedInvitation = value; } },
      });
    });
    const owner = await createLobby(request);
    const auth = { Authorization: `Bearer ${owner.token}` };
    let playerContext;
    try {
      await openOrganizer(page, owner);
      const invitation = page.getByRole("region", { name: "Invite players" });
      const link = new URL(baseURL);
      link.hash = `/join/${owner.game.invitationCode}`;
      await expect(invitation.getByRole("link")).toHaveAttribute("href", link.href);
      await expect(invitation.locator("code")).toHaveText(owner.game.invitationCode);
      expect(await decodeQR(page)).toBe(link.href);
      expect(new URL(link).origin).toBe(new URL(baseURL).origin);
      expect(link.href).not.toContain(owner.managementCode);
      expect(new URL(link).search).toBe("");
      await invitation.getByRole("button", { name: "Copy join link", exact: true }).click();
      expect(await page.evaluate(() => window.copiedInvitation)).toBe(link.href);
      await invitation.getByRole("button", { name: "Copy lobby code", exact: true }).click();
      expect(await page.evaluate(() => window.copiedInvitation)).toBe(owner.game.invitationCode);
      await expect(page.getByLabel("Player names")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`lobby-invitation-${viewport.width}.png`), fullPage: true });

      playerContext = await browser.newContext({ baseURL });
      const player = await playerContext.newPage();
      await player.goto(link.href);
      // The QR link lands straight on step 2, which names the game.
      await expect(player.getByRole("heading", { name: /^Joining / })).toContainText(owner.game.name);
      await expect(player.getByLabel("Lobby code", { exact: true })).toHaveCount(0);
      await fillName(player, `QR player ${viewport.width}`);
      await player.getByRole("button", { name: "Join game", exact: true }).click();
      await expect(player.getByRole("heading", { name: "Save your recovery code", exact: true })).toBeVisible();
      await player.getByRole("button", { name: "Continue to game", exact: true }).click();
      await expect(player.getByText(`Playing as QR player ${viewport.width}`, { exact: true })).toBeVisible();
      const row = page.getByRole("row").filter({ hasText: `QR player ${viewport.width}` });
      await expect(row.getByRole("button", { name: "Reset code", exact: true })).toBeVisible();
      await expect(row.getByRole("button", { name: "Add photo", exact: true })).toBeVisible();

      await request.post(`/api/games/${owner.game.id}/end`, { headers: auth });
      await expect(invitation).toHaveCount(0);
    } finally {
      await playerContext?.close();
      await request.post(`/api/games/${owner.game.id}/end`, { headers: auth });
    }
  });
}

test("clipboard denial leaves a readable invitation and manual-copy guidance", async ({ page, request }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("Clipboard unavailable"); } },
    });
  });
  const owner = await createLobby(request);
  try {
    await openOrganizer(page, owner);
    const invitation = page.getByRole("region", { name: "Invite players" });
    await invitation.getByRole("button", { name: "Copy join link", exact: true }).click();
    await expect(invitation.getByRole("status").filter({ hasText: "Select the text to copy it manually." })).toBeVisible();
    await expect(invitation.getByRole("link")).toBeVisible();
    await expect(invitation.locator("code")).toHaveText(owner.game.invitationCode);
  } finally {
    await request.post(`/api/games/${owner.game.id}/end`, { headers: { Authorization: `Bearer ${owner.token}` } });
  }
});

test("organizer downloads the lobby QR as a decodable PNG", async ({ page, request, baseURL }) => {
  const owner = await createLobby(request);
  try {
    await openOrganizer(page, owner);
    const invitation = page.getByRole("region", { name: "Invite players" });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      invitation.getByRole("button", { name: "Download QR", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`elimin8-${owner.game.invitationCode}.png`);
    const base64 = (await readFile(await download.path())).toString("base64");
    const decoded = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      return { width: image.width, height: image.height, pixels: Array.from(context.getImageData(0, 0, image.width, image.height).data) };
    }, base64);
    expect(decoded.width).toBe(1024);
    const link = new URL(baseURL);
    link.hash = `/join/${owner.game.invitationCode}`;
    expect(jsQR(new Uint8ClampedArray(decoded.pixels), decoded.width, decoded.height)?.data).toBe(link.href);
    // Share is only offered where the browser can share files.
    const canShare = await page.evaluate(() => typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([], "a.png", { type: "image/png" })] }));
    await expect(invitation.getByRole("button", { name: "Share QR", exact: true })).toHaveCount(canShare ? 1 : 0);
  } finally {
    await request.post(`/api/games/${owner.game.id}/end`, { headers: { Authorization: `Bearer ${owner.token}` } });
  }
});

test("QR rendering failure keeps readable link and code available", async ({ page, request }) => {
  const owner = await createLobby(request);
  const longCode = "A".repeat(4000); // Deliberately exceeds the QR encoder capacity.
  await page.route(`**/api/games/${owner.game.id}`, async (route) => {
    const response = await route.fetch();
    const game = await response.json();
    await route.fulfill({ response, json: { ...game, invitationCode: longCode } });
  });
  try {
    await openOrganizer(page, owner);
    const invitation = page.getByRole("region", { name: "Invite players" });
    await expect(invitation.getByRole("status").filter({ hasText: "The QR code could not be displayed." })).toBeVisible();
    await expect(invitation.getByRole("link")).toBeVisible();
    await expect(invitation.locator("code")).toHaveText(longCode);
    await expect(invitation.getByRole("button", { name: "Copy lobby code", exact: true })).toBeEnabled();
  } finally {
    await page.unroute(`**/api/games/${owner.game.id}`);
    await request.post(`/api/games/${owner.game.id}/end`, { headers: { Authorization: `Bearer ${owner.token}` } });
  }
});
