import { test, expect } from "@playwright/test";
import { givePlayersPhotos } from "./helpers/photos.js";
import { selfJoinPlayers } from "./helpers/selfJoin.js";
import { openGameSection } from "./helpers/gameMenu.js";

const auth = (a) => ({ Authorization: `Bearer ${a.token}` });
const PHONE = { width: 360, height: 640 };

// A started three-player game. players[i] are the admissions (token, game.me).
async function startGame(request) {
  const owner = await (await request.post("/api/games", { data: { name: `Banner ${Date.now()}-${Math.random().toString(36).slice(2, 6)}` } })).json();
  const base = `/api/games/${owner.game.id}`;
  const headers = auth(owner);
  const joined = await selfJoinPlayers(request, owner.game.invitationCode, ["Alice", "Bob", "Charlie"]);
  await request.post(`${base}/missions`, { headers, data: { texts: ["One", "Two", "Three"] } });
  await givePlayersPhotos(request, base, headers);
  expect((await request.post(`${base}/start`, { headers })).status()).toBe(200);
  const players = joined.map((j) => j.admission);
  const view = async (a) => (await request.get(base, { headers: auth(a) })).json();
  // Alice hunts her victim; the victim is the player who will be asked.
  const killer = players[0];
  const victimId = (await view(killer)).me.victim.id;
  const victim = players.find((p) => p.game.me.id === victimId);
  const observer = players.find((p) => p !== killer && p !== victim);
  const report = async () => (await request.post(`${base}/eliminations`, { headers: auth(killer), data: { victimId } })).json();
  return { owner, base, headers, killer, victim, observer, view, report };
}

// A phone-sized browser with the given player signed in. `vibrate` replaces
// navigator.vibrate: "record" keeps the calls, "missing" removes it, "throws" makes it fail.
async function openPlayer(browser, game, access, { vibrate = "record" } = {}) {
  const context = await browser.newContext({ viewport: PHONE });
  await context.addInitScript(
    ({ access, vibrate }) => {
      sessionStorage.setItem("elimin8.access.v1", JSON.stringify([access]));
      window.__vibrations = [];
      if (vibrate === "record") Object.defineProperty(navigator, "vibrate", { configurable: true, value: (p) => (window.__vibrations.push(p), true) });
      if (vibrate === "missing") Object.defineProperty(navigator, "vibrate", { configurable: true, value: undefined });
      if (vibrate === "throws") Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => { throw new Error("blocked"); } });
    },
    { access, vibrate },
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/#/player/${game.owner.game.id}`);
  await expect(page.getByText("Live updates connected", { exact: true })).toBeVisible();
  return { context, page, errors };
}

const banner = (page) => page.getByRole("region", { name: "Elimination confirmation", exact: true });

test("the banner appears live, stays in view on every section at 360px, and never hides the menu button", async ({ browser, request }) => {
  const game = await startGame(request);
  const { context, page, errors } = await openPlayer(browser, game, game.victim);
  try {
    // Nothing is pending: no banner, but the live region is already there to announce it.
    await expect(banner(page)).toHaveCount(0);
    const live = page.locator(".elimination-banner-live");
    await expect(live).toHaveAttribute("aria-live", "assertive");
    await expect(live).toHaveText("");
    expect(await page.evaluate(() => window.__vibrations.length)).toBe(0);

    // The claim arrives over MQTT with no reload and no interaction.
    await game.report();
    await expect(banner(page)).toBeVisible();
    await expect(live.getByRole("region", { name: "Elimination confirmation" })).toContainText("says they got you");
    await expect(banner(page)).toBeInViewport({ ratio: 1 });
    // Phones vibrate exactly once for the claim.
    expect(await page.evaluate(() => window.__vibrations)).toEqual([[250, 100, 250]]);

    // Every section shows it, fully visible without scrolling, above the menu button and not overlapping it.
    for (const section of ["Hunt", "Board", "Me", "Hunt"]) {
      await openGameSection(page, section);
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toBeInViewport({ ratio: 1 });
      const toggle = page.getByRole("button", { name: /^Menu/ });
      await expect(toggle).toBeVisible();
      // The banner pins to the top over scrolled content by design, so where the
      // page happens to be scrolled (Playwright's click on the menu entry moves
      // it) decides whether it overlaps the button. Centre the button so the
      // banner (taller since #147) is above it, then check.
      await toggle.evaluate(el => el.scrollIntoView({ block: "center" }));
      await expect(toggle).toBeInViewport({ ratio: 1 });
      const a = await banner(page).boundingBox();
      const b = await toggle.boundingBox();
      expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);
      expect(a.width).toBeLessThanOrEqual(PHONE.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect((await page.evaluate(() => window.__vibrations)).length).toBe(1); // not again on navigation

    // The old inline prompt is gone: the question exists once, in the banner.
    await expect(page.getByText("Were you eliminated?")).toHaveCount(1);
    await expect(page.locator(".eliminations .confirmation-request")).toHaveCount(0);
    await expect(page.locator(".eliminations").getByText("Were you eliminated?")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("the banner stays pinned to the top while the page scrolls", async ({ browser, request }) => {
  const game = await startGame(request);
  const { context, page } = await openPlayer(browser, game, game.victim);
  try {
    await game.report();
    await expect(banner(page)).toBeVisible();
    // Make the page tall, then scroll far down.
    await page.evaluate(() => {
      const spacer = document.createElement("div");
      spacer.style.height = "3000px";
      document.querySelector("main").appendChild(spacer);
      window.scrollTo(0, 1500);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
    // Pinned at the top once its short slide-in has finished.
    await expect
      .poll(async () => (await banner(page).boundingBox()).y)
      .toBeGreaterThanOrEqual(-1);
    expect((await banner(page).boundingBox()).y).toBeLessThanOrEqual(2);
    await expect(banner(page)).toBeInViewport({ ratio: 1 });
    // And it is the topmost thing there, so a tap on it reaches the buttons.
    const hit = await page.evaluate(() => {
      const el = document.elementFromPoint(window.innerWidth / 2, 20);
      return !!el?.closest(".elimination-banner");
    });
    expect(hit).toBe(true);
  } finally {
    await context.close();
  }
});

test("a pending claim is there on load and for a player who opens the app later", async ({ browser, request }) => {
  const game = await startGame(request);
  await game.report(); // nobody has the page open yet
  const first = await openPlayer(browser, game, game.victim);
  try {
    await expect(banner(first.page)).toBeVisible();
    await first.page.reload();
    await expect(banner(first.page)).toBeVisible();
  } finally {
    await first.context.close();
  }
  const later = await openPlayer(browser, game, game.victim);
  try {
    await expect(banner(later.page)).toBeVisible();
    await expect(banner(later.page)).toBeInViewport({ ratio: 1 });
  } finally {
    await later.context.close();
  }
});

test("accept and decline use the existing endpoints; an error shows in the banner and the claim stays open", async ({ browser, request }) => {
  const game = await startGame(request);
  const { context, page } = await openPlayer(browser, game, game.victim);
  try {
    const first = await game.report();
    await expect(banner(page)).toBeVisible();
    const responses = [];
    page.on("request", (r) => {
      if (r.url().includes("/eliminations/") && r.method() === "POST") responses.push(r.url().split("/api/")[1]);
    });

    // A failing answer is reported inside the banner, which stays so the player can retry.
    await page.route("**/eliminations/*/response", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Temporary confirmation failure" }) }));
    await banner(page).getByRole("button", { name: "Decline elimination" }).click();
    await expect(banner(page).getByRole("alert")).toContainText("Temporary confirmation failure");
    await expect(banner(page)).toBeVisible();
    await expect(banner(page).getByRole("button", { name: "Accept elimination" })).toBeEnabled();
    await page.unroute("**/eliminations/*/response");

    // Decline resolves it: the banner disappears and nothing changes for the player.
    await banner(page).getByRole("button", { name: "Decline elimination" }).click();
    await expect(banner(page)).toHaveCount(0);
    expect(responses.at(-1)).toBe(`games/${game.owner.game.id}/eliminations/${first.id}/response`);
    expect((await game.view(game.victim)).me.eliminatedAt).toBeUndefined();

    // A new claim shows again, live; Accept eliminates the player and the banner is gone.
    await game.report();
    await expect(banner(page)).toBeVisible();
    await banner(page).getByRole("button", { name: "Accept elimination" }).click();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "You have been eliminated." })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("the banner disappears live when the claim is cancelled", async ({ browser, request }) => {
  const game = await startGame(request);
  const { context, page } = await openPlayer(browser, game, game.victim);
  try {
    await game.report();
    await expect(banner(page)).toBeVisible();
    // Ending the game cancels pending claims.
    expect((await request.post(`${game.base}/end`, { headers: game.headers })).status()).toBe(200);
    await expect(banner(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("only the player being asked sees the banner", async ({ browser, request }) => {
  const game = await startGame(request);
  const killerPage = await openPlayer(browser, game, game.killer);
  const observerPage = await openPlayer(browser, game, game.observer);
  const victimPage = await openPlayer(browser, game, game.victim);
  try {
    await game.report();
    await expect(banner(victimPage.page)).toBeVisible();
    await expect(banner(killerPage.page)).toHaveCount(0);
    await expect(banner(observerPage.page)).toHaveCount(0);
    expect(await killerPage.page.evaluate(() => window.__vibrations.length)).toBe(0);
    expect(await observerPage.page.evaluate(() => window.__vibrations.length)).toBe(0);
  } finally {
    for (const p of [killerPage, observerPage, victimPage]) await p.context.close();
  }
});

test("a browser without vibration, or one that refuses it, still shows the banner without errors", async ({ browser, request }) => {
  for (const vibrate of ["missing", "throws"]) {
    const game = await startGame(request);
    const { context, page, errors } = await openPlayer(browser, game, game.victim, { vibrate });
    try {
      await game.report();
      await expect(banner(page)).toBeVisible();
      await banner(page).getByRole("button", { name: "Decline elimination" }).click();
      await expect(banner(page)).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test("the banner shows the mission reported by the killer, to the victim only, and the receipt matches (#147)", async ({ browser, request }) => {
  const game = await startGame(request);
  const reported = (await game.view(game.killer)).me.mission;
  expect(reported).toBeTruthy();
  const victimPage = await openPlayer(browser, game, game.victim);
  try {
    await game.report();
    const region = banner(victimPage.page);
    await expect(region).toBeVisible();
    await expect(region).toContainText(`${game.killer.game.me.name} says they got you with the mission:`);
    await expect(region.locator(".elimination-banner-mission")).toHaveText(reported);
    expect(await victimPage.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // The API carries the mission only for the victim (and killer/organizer), never for a bystander or the public board.
    expect((await game.view(game.victim)).eliminations[0].mission).toBe(reported);
    expect((await game.view(game.killer)).eliminations[0].mission).toBe(reported);
    const owner = await (await request.get(game.base, { headers: game.headers })).json();
    expect(owner.eliminations[0].mission).toBe(reported);
    expect((await game.view(game.observer)).eliminations).toBeUndefined();
    const board = await request.get(`/api/board/${game.owner.game.id}`);
    expect(JSON.stringify(await board.json())).not.toContain(reported);

    await region.getByRole("button", { name: "Accept elimination" }).click();
    await expect(victimPage.page.getByRole("heading", { name: "You have been eliminated." })).toBeVisible();
    expect((await game.view(game.victim)).me.elimination.mission).toBe(reported);
    await expect(victimPage.page.getByLabel("Elimination notice")).toContainText(reported);
    // Answered claims no longer carry the mission.
    expect((await game.view(game.victim)).eliminations[0].mission).toBeUndefined();
  } finally {
    await victimPage.context.close();
  }
});
