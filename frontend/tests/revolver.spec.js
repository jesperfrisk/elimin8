import { test, expect } from "@playwright/test";

// The revolver scene preview exists only under `npm run dev`. Run these against the
// Vite dev server (no backend needed):
//   npm run dev -- --port 5199   then   E2E_BASE_URL=http://localhost:5199 npx playwright test revolver
// Against the Docker/production build the page is absent and the suite skips itself.

const SHOTS = process.env.REVOLVER_SHOTS; // optional directory for per-phase screenshots

async function openPreview(page) {
  await page.goto("/#/dev/revolver");
  const present = await page
    .getByTestId("revolver-preview")
    .waitFor({ timeout: 4000 })
    .then(() => true, () => false);
  test.skip(!present, "revolver preview is dev-server only");
  await expect(page.locator(".roulette-scene")).toBeVisible();
}

async function engine(page) {
  return page.locator(".roulette-scene").getAttribute("data-engine");
}

async function waitFor3d(page) {
  await expect.poll(() => page.evaluate(() => !!window.__revolver)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__revolver.getState().frames)).toBeGreaterThan(2);
}

const phaseButton = (page, name) => page.getByRole("button", { name, exact: true });

test("the preview steps through every phase in 3D", async ({ page }) => {
  await openPreview(page);
  test.skip((await engine(page)) !== "3d", "no WebGL in this browser");
  await waitFor3d(page);
  for (const phase of ["intro", "aim", "click", "bang"]) {
    await phaseButton(page, phase).click();
    await expect(page.locator(".roulette-scene")).toHaveAttribute("data-phase", phase);
    await expect.poll(() => page.evaluate(() => window.__revolver.getState().phase)).toBe(phase);
    await page.waitForTimeout(phase === "intro" ? 4200 : phase === "aim" ? 1500 : 700);
    if (SHOTS) await page.locator(".roulette-scene").screenshot({ path: `${SHOTS}/3d-${phase}.png` });
  }
  const state = await page.evaluate(() => window.__revolver.getState());
  expect(state.marked).toBe(true);
});

test("aim holds and spins until the parent changes phase; bang flashes then settles", async ({ page }) => {
  await openPreview(page);
  test.skip((await engine(page)) !== "3d", "no WebGL in this browser");
  await waitFor3d(page);
  await phaseButton(page, "aim").click();
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => window.__revolver.getState().spinAngle);
  await page.waitForTimeout(500);
  const b = await page.evaluate(() => window.__revolver.getState().spinAngle);
  expect(b).not.toBe(a);
  // The flash lasts a fraction of a second, so sample every animation frame in the
  // page rather than polling from the test, which can step right over it.
  const peak = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let max = 0;
        const started = performance.now();
        const sample = () => {
          max = Math.max(max, window.__revolver?.getState().flash ?? 0);
          if (performance.now() - started < 1200) requestAnimationFrame(sample);
          else resolve(max);
        };
        [...document.querySelectorAll("button")].find((b) => b.textContent === "bang").click();
        requestAnimationFrame(sample);
      }),
  );
  expect(peak).toBeGreaterThan(0.05);
  await expect.poll(() => page.evaluate(() => window.__revolver.getState().flash), { timeout: 3000 }).toBeLessThan(0.01);
});

test("reduced motion: no flash, no spinning", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPreview(page);
  test.skip((await engine(page)) !== "3d", "no WebGL in this browser");
  await waitFor3d(page);
  await phaseButton(page, "aim").click();
  await page.waitForTimeout(400);
  const a = await page.evaluate(() => window.__revolver.getState().spinAngle);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__revolver.getState().spinAngle)).toBe(a);
  await phaseButton(page, "bang").click();
  let peak = 0;
  for (let i = 0; i < 10; i++) {
    peak = Math.max(peak, await page.evaluate(() => window.__revolver.getState().flash));
    await page.waitForTimeout(80);
  }
  expect(peak).toBe(0);
});

test("the 2D fallback plays the same phases and honours reduced motion", async ({ page }) => {
  await openPreview(page);
  await page.getByLabel("2D fallback").check();
  await expect(page.locator(".roulette-scene")).toHaveAttribute("data-engine", "2d");
  for (const phase of ["intro", "aim", "click", "bang"]) {
    await phaseButton(page, phase).click();
    await expect(page.getByTestId("revolver-fallback")).toHaveClass(new RegExp(`phase-${phase}`));
    if (phase !== "intro") await expect(page.getByTestId("fallback-card")).toContainText("Ada Lovelace");
    await page.waitForTimeout(phase === "intro" ? 4200 : 600);
    if (SHOTS) await page.locator(".roulette-scene").screenshot({ path: `${SHOTS}/2d-${phase}.png` });
  }
  await expect(page.getByTestId("fallback-card")).toContainText("ELIMINATED");
  await page.getByRole("combobox").selectOption("anonymous");
  await phaseButton(page, "aim").click();
  await expect(page.getByTestId("fallback-card")).toContainText("Unknown target");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.getByTestId("revolver-fallback")).toHaveClass(/is-reduced/);
  const animation = await page.locator(".revolver-2d .card2d").evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe("none");
});

test("onPhaseEnd fires after the phase duration (intro 8 s, then aim+result within 4 s)", async ({ page }) => {
  await openPreview(page);
  await page.getByLabel("Play on").check();
  await phaseButton(page, "intro").click();
  const log = page.getByRole("list", { name: "Phase log" });
  await expect(log).not.toContainText("intro ended");
  await expect(log).toContainText("intro ended", { timeout: 10000 });
  await expect(log).toContainText("aim ended", { timeout: 5000 });
  const text = await log.innerText();
  const secs = (name) => Number(new RegExp(`([\\d.]+)s\\s+${name} ended`).exec(text)[1]);
  expect(secs("intro")).toBeGreaterThanOrEqual(7.9);
  expect(secs("intro")).toBeLessThan(8.6);
  await expect(log).toContainText("bang ended", { timeout: 5000 });
  const t = await log.innerText();
  expect(Number(/([\d.]+)s\s+bang ended/.exec(t)[1]) - Number(/([\d.]+)s\s+intro ended/.exec(t)[1])).toBeLessThanOrEqual(4.1);
});

test("canvas follows the container size (TV and phone) and releases GPU resources on unmount", async ({ page }) => {
  await openPreview(page);
  test.skip((await engine(page)) !== "3d", "no WebGL in this browser");
  await waitFor3d(page);
  for (const size of [{ width: 1920, height: 1080 }, { width: 390, height: 800 }]) {
    await page.setViewportSize(size);
    await expect
      .poll(async () => {
        const { canvas } = await page.evaluate(() => window.__revolver.getState());
        const box = await page.locator(".roulette-scene canvas").boundingBox();
        return Math.abs(canvas.cssWidth - Math.round(box.width)) <= 1 && canvas.width >= canvas.cssWidth;
      })
      .toBe(true);
  }
  const before = await page.evaluate(() => ({ ...window.__revolverStats }));
  await page.goto("/#/");
  await expect.poll(() => page.evaluate(() => window.__revolverStats.disposed)).toBe(before.created);
  const last = await page.evaluate(() => window.__revolverStats.lastDisposed);
  expect(last).toEqual({ geometries: 0, textures: 0 });
});

test("the app does not link to the preview", async ({ page }) => {
  await page.goto("/#/");
  await expect(page.locator("a[href*='dev/revolver']")).toHaveCount(0);
});
