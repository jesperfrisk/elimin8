import { avatarHue, initials } from "../boardLayout";

// The target card of the 3D scene, drawn on a 2D canvas that becomes a texture:
// the player's photo, or their initials on a colour from their id, or, with no
// target, an anonymous silhouette. After the shot it is marked with a red X.

export const CARD_W = 512;
export const CARD_H = 672;
const INK = "#eef1e9";

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function silhouette(ctx, x, y, w, h) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#3a463e");
  g.addColorStop(1, "#1b2720");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#0b110e";
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h * 0.36, w * 0.19, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h * 0.98, w * 0.38, h * 0.36, 0, Math.PI, 0);
  ctx.fill();
}

/**
 * Draw the card. `image` is a loaded HTMLImageElement (or null). Returns nothing;
 * the caller marks the texture for upload.
 */
export function drawTargetCard(ctx, { target = null, image = null, marked = false } = {}) {
  const w = CARD_W;
  const h = CARD_H;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  roundRect(ctx, 6, 6, w - 12, h - 12, 34);
  ctx.clip();
  ctx.fillStyle = "#1b2720";
  ctx.fillRect(0, 0, w, h);
  const px = 26;
  const py = 26;
  const pw = w - 52;
  const ph = h - 52 - 110; // the picture, with a name strip underneath
  ctx.save();
  roundRect(ctx, px, py, pw, ph, 22);
  ctx.clip();
  if (!target) {
    silhouette(ctx, px, py, pw, ph);
  } else if (image && image.naturalWidth) {
    // "cover" fit
    const scale = Math.max(pw / image.naturalWidth, ph / image.naturalHeight);
    const iw = image.naturalWidth * scale;
    const ih = image.naturalHeight * scale;
    ctx.drawImage(image, px + (pw - iw) / 2, py + (ph - ih) / 2, iw, ih);
  } else {
    const hue = avatarHue(target.id);
    const g = ctx.createLinearGradient(0, py, 0, py + ph);
    g.addColorStop(0, `hsl(${hue} 60% 36%)`);
    g.addColorStop(1, `hsl(${hue} 50% 24%)`);
    ctx.fillStyle = g;
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = "#fff";
    ctx.font = "700 190px 'Space Grotesk', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials(target.name), px + pw / 2, py + ph / 2);
  }
  if (marked) {
    ctx.fillStyle = "rgba(11,17,14,0.55)";
    ctx.fillRect(px, py, pw, ph);
  }
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.font = "700 46px 'Space Grotesk', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let name = target ? target.name : "Unknown target";
  while (name.length > 2 && ctx.measureText(name).width > w - 70) name = name.slice(0, -2) + "…";
  ctx.fillText(name, w / 2, h - 78);
  ctx.fillStyle = marked ? "#ff5c6a" : "#c5f578";
  ctx.font = "600 24px 'Space Grotesk', system-ui, sans-serif";
  ctx.fillText(marked ? "ELIMINATED" : target ? "TARGET" : "ANONYMOUS", w / 2, h - 36);
  if (marked) {
    ctx.strokeStyle = "#ff5c6a";
    ctx.lineWidth = 22;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(px + 30, py + 30);
    ctx.lineTo(px + pw - 30, py + ph - 30);
    ctx.moveTo(px + pw - 30, py + 30);
    ctx.lineTo(px + 30, py + ph - 30);
    ctx.stroke();
  }
  ctx.restore();
  ctx.lineWidth = 8;
  ctx.strokeStyle = marked ? "#ff5c6a" : "#c5f578";
  roundRect(ctx, 6, 6, w - 12, h - 12, 34);
  ctx.stroke();
}

const images = new Map();

/** Load (and cache) a photo; resolves null if it cannot be loaded. */
export function loadCardImage(url) {
  if (!url) return Promise.resolve(null);
  if (!images.has(url)) {
    images.set(
      url,
      new Promise((resolve) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = url;
      }),
    );
  }
  return images.get(url);
}
