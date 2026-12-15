// Experimental live car model for Model S, Model Three, Martin (tire pressure) and Plaid Track.
// The companion renders only the player's car (beamng/.../drivedeck/camera.lua) on a transparent
// magenta background. If the game keeps the transparency, the frame is used as it is; if it comes
// back opaque, the background colour (read from the corners) is keyed out. Either way the result is
// trimmed to the car, so it sits where the illustration did.

// Clears the background in RGBA pixel data, in place, and returns the car's bounding box (or null).
export function keyOutBackground(pixels, width, height, { tolerance = 48, softness = 40, minAlpha = 24, allowFull = false } = {}) {
  const corner = i => [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
  const corners = [0, (width - 1) * 4, (height - 1) * width * 4, (height * width - 1) * 4].map(corner);
  const opaque = corners.every(c => c[3] > 240);
  if (opaque) {
    const key = [0, 1, 2].map(k => corners.reduce((sum, c) => sum + c[k], 0) / 4);
    for (let i = 0; i < pixels.length; i += 4) {
      const d = Math.max(Math.abs(pixels[i] - key[0]), Math.abs(pixels[i + 1] - key[1]), Math.abs(pixels[i + 2] - key[2]));
      if (d < tolerance) pixels[i + 3] = 0;
      else if (d < tolerance + softness) {
        const a = (d - tolerance) / softness; pixels[i + 3] = Math.round(pixels[i + 3] * a);
        // Remove the background tint the edge pixels picked up.
        for (let k = 0; k < 3; k++) pixels[i + k] = Math.max(0, Math.min(255, Math.round((pixels[i + k] - key[k] * (1 - a)) / a)));
      }
    }
  }
  // The car is the biggest solid piece: parts torn off in a crash, separated from it by empty space,
  // are left out of the box, so the car does not shrink to make room for a wheel flying away.
  const cols = new Uint32Array(width), rows = new Uint32Array(height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (pixels[(y * width + x) * 4 + 3] >= minAlpha) { cols[x]++; rows[y]++; }
  const main = counts => { const gap = Math.max(3, Math.round(counts.length * .02)); let best = null, start = -1, end = -1, mass = 0, empty = 0;
    const close = () => { if (start >= 0 && (!best || mass > best.mass)) best = { start, end, mass }; start = -1; mass = 0; };
    for (let i = 0; i < counts.length; i++) { if (counts[i]) { if (start < 0) start = i; end = i; mass += counts[i]; empty = 0; } else if (start >= 0 && ++empty >= gap) close(); }
    close(); return best; };
  const xs = main(cols); if (!xs) return null;
  rows.fill(0); for (let y = 0; y < height; y++) for (let x = xs.start; x <= xs.end; x++) if (pixels[(y * width + x) * 4 + 3] >= minAlpha) rows[y]++;
  const ys = main(rows); if (!ys) return null;
  const minX = xs.start, maxX = xs.end, minY = ys.start, maxY = ys.end;
  // A frame that is nearly all "car" means keying failed; keep the illustration instead.
  if (!allowFull && (maxX - minX + 1) * (maxY - minY + 1) > width * height * .97 && opaque) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

// The decks, besides Model S and Model Three, with a place for the live car, and the view it belongs to.
export const showsRealCar = (deck, settings) => (deck === 'martin' && settings.martinCenter === 'tires') || (deck === 'plaid-track' && settings.plaidView === 'plaid');
export const realCarSwitch = id => `<div class="tesla-live-switches real-car-switch" id="${id}" role="group" aria-label="Live game renders" hidden><button role="switch" aria-checked="true"><i aria-hidden="true"></i>Real car</button></div>`;
export const LIVE_CAR_STALE_MS = 2500;
// One canvas showing the live car while frames keep arriving. The deck shows its illustration otherwise.
export class RealCar {
  constructor(canvas, toggle, actions) {
    this.canvas = canvas; this.toggle = toggle; this.drawn = null;
    const button = toggle.querySelector('button');
    button.onclick = () => actions.drivingOptions?.({ liveCarModel: button.getAttribute('aria-checked') !== 'true' });
  }
  // visible: this deck is on its car view. Returns true while the live car replaces the illustration.
  update(visible, { settings, data }) {
    this.toggle.hidden = !visible;
    const on = settings.liveCarModel !== false; this.toggle.querySelector('button').setAttribute('aria-checked', String(on));
    const frame = globalThis.driveDeckCar, live = visible && on && !settings.demo && !!data.connected && !!frame && performance.now() - frame.time < LIVE_CAR_STALE_MS;
    if (!live) this.drawn = null;
    else if (this.drawn !== frame.image && drawCarCutout(this.canvas, frame.image)) this.drawn = frame.image;
    this.canvas.hidden = !this.drawn;
    return !!this.drawn;
  }
}

let work;
// Draws the cut-out car into canvas, sized to the car. Returns false when no car was found.
export function drawCarCutout(canvas, image) {
  const w = image.width, h = image.height; if (!w || !h) return false;
  work ??= document.createElement('canvas');
  if (work.width !== w || work.height !== h) { work.width = w; work.height = h; }
  const ctx = work.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, w, h); ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, w, h), box = keyOutBackground(data.data, w, h);
  if (!box) return false;
  ctx.putImageData(data, 0, 0);
  if (canvas.width !== box.width || canvas.height !== box.height) { canvas.width = box.width; canvas.height = box.height; }
  const out = canvas.getContext('2d'); out.clearRect(0, 0, box.width, box.height);
  out.drawImage(work, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  return true;
}
