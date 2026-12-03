import { expect } from "@playwright/test";
// Pass Playwright's isolated `request` fixture, not page.request/context.request:
// joining issues a remember cookie and must not sign a browser into a fixture.
// Admissions and recovery codes stay in test memory; this helper writes no storage.
// The join API takes firstName + lastName. Fixtures keep passing one string:
// it is split on the first space, and a single word gets the last name "Tester".
export function splitFixtureName(name) {
  const [firstName, ...rest] = name.trim().split(/\s+/);
  return { firstName, lastName: rest.join(" ") || "Tester" };
}

// Fill the join form's two name fields from one "First Last" string.
export async function fillName(scope, name) {
  const { firstName, lastName } = splitFixtureName(name);
  await scope.getByLabel("First name", { exact: true }).fill(firstName);
  await scope.getByLabel("Last name", { exact: true }).fill(lastName);
}

export async function selfJoin(request, invitationCode, name) {
  let response;
  try {
    response = await request.post("/api/join", {
      data: { invitationCode, ...splitFixtureName(name) },
    });
  } catch {
    throw new Error(`Self-join setup for ${JSON.stringify(name)} could not reach /api/join`);
  }
  const data = await response.json().catch(() => null);
  if (response.status() !== 201) {
    throw new Error(
      `Self-join setup for ${JSON.stringify(name)} expected a new player (201), got ${response.status()}: ${data?.error || "no API error detail"}`,
    );
  }
  if (!data?.game?.me?.id || !data.token || !data.recoveryCode) {
    throw new Error(`Self-join setup for ${JSON.stringify(name)} returned an incomplete admission`);
  }
  const { recoveryCode, ...admission } = data;
  return { id: admission.game.me.id, name: admission.game.me.name, admission, recoveryCode };
}

// Sequential registration keeps fixture order stable and avoids rate-limit bursts.
export async function selfJoinPlayers(request, invitationCode, names) {
  const players = [];
  for (const name of names) {
    const player = await selfJoin(request, invitationCode, name);
    if (players.some(existing => existing.id === player.id)) {
      throw new Error(`Self-join setup for ${JSON.stringify(name)} reused a player identity`);
    }
    players.push(player);
  }
  return players;
}

// Two-step join: type the lobby code on step 1 (#/player), press Continue, and wait
// for step 2 (#/join/<CODE>) where the name and photo go.
export async function openJoinStep2(page, code, gameName) {
  await page.goto("/#/player");
  await page.getByLabel("Lobby code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL(new RegExp(`#/join/${code}$`));
  await waitForJoinStep2(page, gameName);
}

// Step 2 is showing: "Joining <game>" plus the name fields (and no lobby code field).
export async function waitForJoinStep2(page, gameName) {
  const heading = page.getByRole("heading", { name: /^Joining / });
  await heading.waitFor();
  if (gameName) await expect(heading).toContainText(gameName);
  await expect(page.getByLabel("Lobby code", { exact: true })).toHaveCount(0);
}

// Stub the lobby lookup for a made-up code, for specs that mock /api/join too.
export async function stubLobby(page, code = "TEST2345", name = "Stub lobby") {
  await page.route(`**/api/join/${code}`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ contentType: "application/json", body: JSON.stringify({ name, joinable: true }) })
      : route.fallback());
}

// The recovery-code modal that opens over the lobby right after joining (#145).
export const recoveryModal = (page) => page.getByRole("dialog", { name: "Save your recovery code" });

// Wait for the modal and return the code it shows.
export async function readRecoveryCode(page) {
  const modal = recoveryModal(page);
  await expect(modal).toBeVisible();
  return (await modal.locator(".recovery-code").textContent()).trim();
}

// Tap "I've saved it" so the lobby underneath is usable.
export async function acknowledgeRecovery(page) {
  await recoveryModal(page).getByRole("button", { name: "I’ve saved it", exact: true }).click();
  await expect(recoveryModal(page)).toHaveCount(0);
}
