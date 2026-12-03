import { givePlayersPhotos } from "./photos.js";

// Open the organizer's "Start game" modal (and nothing else).
export async function openStartModal(page) {
  await page.getByRole("button", { name: /^Start game/ }).click();
  const modal = page.getByRole("dialog", { name: "Start game" });
  await modal.waitFor();
  return modal;
}

// Start an individual game through the modal. Joined players need a photo before
// the server allows a start, so give them placeholders first (organizer API).
export async function startIndividualViaModal(page, request, base, headers) {
  await givePlayersPhotos(request, base, headers);
  const modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  return modal;
}
