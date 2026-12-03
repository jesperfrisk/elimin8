// Photos are optional (#146); starting never needs them. Specs that exercise
// photo display call this to upload a placeholder photo for every joined player
// that has none, as the organizer, via the real API.
// `headers` is the organizer's `{ Authorization: "Bearer ..." }` object.
const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export async function givePlayersPhotos(request, base, headers) {
  const response = await request.get(base, { headers });
  const game = await response.json();
  for (const player of game.players || []) {
    if (!player.joinedAt || player.photoUrl) continue;
    const upload = await request.put(`${base}/players/${player.id}/photo`, {
      headers,
      multipart: { photo: { name: "photo.png", mimeType: "image/png", buffer: PLACEHOLDER_PNG } },
    });
    if (!upload.ok()) throw new Error(`Placeholder photo for ${player.name} failed: ${upload.status()}`);
  }
}
