// Active-game players navigate with the hamburger menu (#127): Hunt (default),
// Team (team games only), Board and Me. Specs call this to open a section
// before asserting on that section's panels.
export async function openGameSection(page, name) {
  const toggle = page.getByRole("button", { name: /^Menu/ });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.getByRole("navigation", { name: "Game sections" }).getByRole("button", { name, exact: true }).click();
}
