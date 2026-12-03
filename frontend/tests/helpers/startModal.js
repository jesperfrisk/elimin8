// Open the organizer's "Start game" modal (and nothing else).
export async function openStartModal(page) {
  await page.getByRole("button", { name: /^Start game/ }).click();
  const modal = page.getByRole("dialog", { name: "Start game" });
  await modal.waitFor();
  return modal;
}

// Start an individual game through the modal. Photos are optional (#146), so
// the signature keeps its old parameters but nothing is uploaded first.
export async function startIndividualViaModal(page) {
  const modal = await openStartModal(page);
  await modal.getByRole("button", { name: "Individual", exact: true }).click();
  await modal.getByRole("button", { name: "Start", exact: true }).click();
  return modal;
}
