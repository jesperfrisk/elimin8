// Renders the lobby QR code as a shareable PNG: QR (with quiet zone), the game
// name and the lobby code underneath. Pure canvas, no dependencies.

const WIDTH = 1024;
const FOOTER = 260;
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function wrapLines(context, text, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const fits = (value) => context.measureText(value).width <= maxWidth;
  const lines = [];
  let line = "";
  for (const word of words) {
    let rest = word;
    // A single over-long word is split by characters.
    while (!fits(rest) && rest.length > 1) {
      if (line) { lines.push(line); line = ""; }
      let cut = rest.length - 1;
      while (cut > 1 && !fits(rest.slice(0, cut))) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    const candidate = line ? `${line} ${rest}` : rest;
    if (fits(candidate)) {
      line = candidate;
    } else {
      lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

// qr: { size, path } as built by LobbyInvite (size includes the quiet zone).
export function renderQrPng({ qr, name, code }) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = WIDTH + FOOTER;
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  // Integer pixels per module keep QR edges crisp and scannable.
  const scale = Math.floor(WIDTH / qr.size);
  const offset = Math.floor((WIDTH - scale * qr.size) / 2);
  context.save();
  context.translate(offset, offset);
  context.scale(scale, scale);
  context.fillStyle = "#000";
  context.fill(new Path2D(qr.path));
  context.restore();

  context.fillStyle = "#000";
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.font = `600 56px ${FONT}`;
  const lines = wrapLines(context, name || "Elimin8", WIDTH - 120, 2);
  lines.forEach((line, i) => context.fillText(line, WIDTH / 2, WIDTH + 50 + i * 64));
  context.font = "700 72px ui-monospace, Menlo, Consolas, monospace";
  context.fillText(code, WIDTH / 2, WIDTH + FOOTER - 40);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG export failed"))), "image/png");
  });
}
