import { test, expect } from "@playwright/test";
import { selfJoin } from "./helpers/selfJoin.js";

for (const width of [390, 1280]) {
  test(`self-join is the only registration path; organizer recovery reset remains at ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const create = await request.post("/api/games", { data: { name: `Retirement ${Date.now()}-${width}` } });
    expect(create.status()).toBe(201);
    const owner = await create.json();
    const player = await selfJoin(request, owner.game.invitationCode, "Recovery player");
    const auth = { Authorization: `Bearer ${owner.token}` };
    const base = `/api/games/${owner.game.id}`;
    const { managementCode, ...admission } = owner;
    await page.addInitScript((access) => {
      sessionStorage.setItem("elimin8.access.v1", JSON.stringify([access]));
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.copiedRecovery = text; } } });
    }, admission);
    try {
      await page.goto(`/#/organizer/${owner.game.id}`);
      await expect(page.getByRole("region", { name: "Invite players" })).toBeVisible();
      await expect(page.getByLabel("Player names", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Add players", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Copy all invitations", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Copy invitation", exact: true })).toHaveCount(0);
      const retired = await request.post(`${base}/players`, { headers: auth, data: { names: ["Cannot pre-add"] } });
      expect([404, 405]).toContain(retired.status());
      const roster = page.getByRole("row").filter({ hasText: "Recovery player" });
      await expect(roster.getByRole("button", { name: "Add photo", exact: true })).toBeVisible();
      page.once("dialog", dialog => dialog.accept());
      await roster.getByRole("button", { name: "Reset code", exact: true }).click();
      await expect(page.getByRole("heading", { name: "New recovery codes", exact: true })).toBeVisible();
      const panel = page.locator(".secret-panel").filter({ has: page.getByRole("heading", { name: "New recovery codes" }) });
      const resetCode = await panel.locator(".issued-code code").textContent();
      expect(resetCode).toHaveLength(8);
      expect(resetCode).not.toBe(player.recoveryCode);
      await panel.getByRole("button", { name: "Copy recovery code", exact: true }).click();
      const copied = await page.evaluate(() => window.copiedRecovery);
      expect(copied).toContain(resetCode);
      expect(copied).toContain(owner.game.invitationCode);
      expect(copied).not.toContain("http");
      const recover = code => request.post("/api/access", { data: { invitationCode: owner.game.invitationCode, code, role: "player" } });
      expect((await recover(player.recoveryCode)).status()).toBe(401);
      expect((await request.get(base, { headers: { Authorization: `Bearer ${player.admission.token}` } })).status()).toBe(401);
      const recovered = await recover(resetCode);
      expect(recovered.status()).toBe(200);
      expect((await recovered.json()).game.me.id).toBe(player.id);
      const stored = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
      expect(stored).not.toContain(resetCode);
      expect(stored).not.toContain(player.recoveryCode);
      expect(stored).not.toContain(managementCode);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`recovery-reset-${width}.png`), fullPage: true });
      await panel.getByRole("button", { name: "Hide recovery codes", exact: true }).click();
      await expect(page.getByRole("heading", { name: "New recovery codes", exact: true })).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("heading", { name: "New recovery codes", exact: true })).toHaveCount(0);
      await expect(roster.getByRole("button", { name: "Reset code", exact: true })).toBeVisible();
    } finally {
      await request.post(`${base}/end`, { headers: auth });
    }
  });
}