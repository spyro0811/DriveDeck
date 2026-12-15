// Reality View: a GTA-style chase view of the world around the car, rendered live by
// BeamNG through the companion. DriveDeck draws the travel line and turn chevrons over it.
import { withTrafficCamera } from './traffic-3d.mjs';
import { drawRouteGuidance } from './turn-arrows.mjs';
import { drawTravelPath } from './travel-path.mjs';
import { gearLabel } from './model.mjs';
import { icon } from './icons.mjs';

// Quality steps, lightest first (src/lib/camera-control.cjs sizes the frame for each).
export const REALITY_QUALITIES = [['low', 'Low'], ['balanced', 'Balanced'], ['high', 'High'], ['ultra', 'Ultra · shadows'], ['max', '1080p · shadows']];
// Performance presets: a frame rate and a quality. Any other combination shows as Custom.
export const REALITY_PRESETS = [
  ['performance', 'Performance', 8, 'low'],
  ['balanced', 'Balanced', 12, 'balanced'],
  ['quality', 'Quality', 20, 'high'],
  ['max', 'Max', 30, 'ultra'],
  ['overkill', 'Overkill', 60, 'max'],
];
// Anything beyond the Max preset can cost a lot of game frame rate.
export const realityHeavy = (fps, quality) => fps > 30 || quality === 'max';
export const realityPreset = (fps, quality) => REALITY_PRESETS.find(([, , f, q]) => f === fps && q === quality)?.[0] || 'custom';
const LIVE_STALE_MS = 1500, LIVE_GRACE_MS = 4000;
// The companion's live chase camera (beamng/.../drivedeck/camera.lua uses the same numbers):
// metres behind and above the car, downward pitch in radians, and field of view in degrees.
// The field of view is horizontal and capped vertically, so a wide deck gets a wide, undistorted frame.
export const LIVE_CHASE_CAMERA = Object.freeze({ back: 16, height: 7, pitch: .26, hfov: 90, maxVfov: 60 });
export const chaseVerticalFov = (width, height) => Math.min(LIVE_CHASE_CAMERA.maxVfov, 2 * Math.atan(Math.tan(LIVE_CHASE_CAMERA.hfov * Math.PI / 360) / (width / height)) * 180 / Math.PI);

// Projection that lines up with a live frame drawn with object-fit: cover.
export function liveOverlayCamera(w, h, imageWidth, imageHeight) {
  const shownHeight = Math.max(w * imageHeight / imageWidth, h);
  return { back: LIVE_CHASE_CAMERA.back, height: LIVE_CHASE_CAMERA.height, pitch: LIVE_CHASE_CAMERA.pitch, horizon: .5, focal: shownHeight / 2 / Math.tan(chaseVerticalFov(imageWidth, imageHeight) * Math.PI / 360) };
}

export function realityMarkup() {
  return `
<section id="reality-deck" class="reality-deck" hidden>
 <div class="reality-stage" id="reality-stage">
  <canvas id="reality-live" class="reality-canvas" aria-label="Live BeamNG chase camera"></canvas>
  <canvas id="reality-overlay" class="reality-canvas" aria-hidden="true"></canvas>
  <div class="reality-vignette" aria-hidden="true"></div>
  <div class="reality-waiting" id="reality-waiting"><b id="reality-waiting-title">Waiting for BeamNG</b><p id="reality-note" role="status"></p></div>
  <header class="reality-top">
   <span class="reality-brand"><b>REALITY</b><small>VIEW</small></span>
   <span class="reality-status" id="reality-status">WAITING FOR BEAMNG</span>
  </header>
  <div class="reality-signal" id="reality-signal-left" data-side="left" hidden>${icon('arrowLeft')}</div>
  <div class="reality-signal" id="reality-signal-right" data-side="right" hidden>${icon('arrowRight')}</div>
  <div class="reality-hud">
   <span class="reality-drive-mode" id="reality-drive-mode"></span>
   <div class="reality-speed"><strong id="reality-speed">—</strong><small id="reality-unit">MPH</small></div>
   <div class="reality-gear-row"><b id="reality-gear">—</b><span id="reality-rpm">— rpm</span></div>
  </div>
 </div>
 <footer class="reality-footer">
  <div class="reality-footer-controls">
   <button class="reality-settings-open" id="reality-settings-open" aria-haspopup="dialog" aria-label="Reality View performance settings">${icon('settings')}</button>
   <div class="reality-switch" id="reality-presets" role="group" aria-label="Performance preset">
    ${REALITY_PRESETS.map(([id, name]) => `<button data-reality-preset="${id}" aria-pressed="false">${name}</button>`).join('')}
   </div>
  </div>
  <div id="reality-media-slot"></div>
  <div class="reality-footer-end"><span class="reality-vehicle">${icon('car')}<span id="reality-vehicle">BeamNG.drive</span></span><span class="reality-fuel" id="reality-fuel">Fuel —</span></div>
 </footer>
 <dialog id="reality-settings" class="reality-settings">
  <header><div><small>REALITY VIEW</small><h2>Performance</h2></div><button id="reality-settings-close" aria-label="Close Reality View settings">${icon('close')}</button></header>
  <section><p>BeamNG renders this view live, so it costs some game frame rate. Lower settings cost less. It slows down on its own when the game drops below 45 FPS.</p>
   <div class="reality-preset-grid" id="reality-preset-grid" role="group" aria-label="Performance preset">
    ${REALITY_PRESETS.map(([id, name, fps, quality]) => `<button data-reality-preset="${id}" aria-pressed="false"><b>${name}</b><small>${fps} FPS · ${REALITY_QUALITIES.find(q => q[0] === quality)[1]}</small></button>`).join('')}
   </div>
   <label>Frame rate <b id="reality-fps-label">12 FPS</b><input id="reality-fps" type="range" min="5" max="60" step="1"></label>
   <label>Quality <b id="reality-quality-label">Balanced</b><input id="reality-quality" type="range" min="0" max="${REALITY_QUALITIES.length - 1}" step="1"></label>
   <p class="reality-custom" id="reality-custom" hidden>Custom settings</p>
   <p class="reality-warning" id="reality-warning" role="alert" hidden>Beyond Max: BeamNG renders this view at up to 60 FPS and 1080p, almost like a second game screen. Expect a big drop in game frame rate and stutter, especially in traffic. The view slows itself down when the game falls below 45 FPS.</p>
  </section>
 </dialog>
</section>`;
}

// Draw a frame to fill the canvas (object-fit: cover), at device resolution.
function drawCover(canvas, image) {
  const r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 1.5), cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const iw = image.width, ih = image.height, scale = Math.max(cw / iw, ch / ih), dw = iw * scale, dh = ih * scale;
  const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
}

export function realityStatus({ connected, live, liveFps, waitedMs, heavy = false, cost = null }) {
  if (!connected) return { status: 'WAITING FOR BEAMNG', title: 'Waiting for BeamNG', note: '' };
  if (live) return { status: (liveFps > 0 ? `LIVE · ${Math.round(liveFps)} FPS` : 'LIVE') + (Number.isFinite(cost) ? ` · GAME ${cost.toFixed(1)} MS PER FRAME` : '') + (heavy ? ' · HEAVY' : ''), title: '', note: '' };
  return waitedMs < LIVE_GRACE_MS
    ? { status: 'STARTING LIVE RENDER', title: 'Starting live render', note: '' }
    : { status: 'NO LIVE FRAMES', title: 'No live frames yet', note: 'Reality View needs the updated companion. Close BeamNG fully, choose Connect → Install companion, then start the game again.' };
}

export class RealityView {
  constructor(ids, actions = {}) {
    this.ids = ids; this.actions = actions;
    this.liveTravel = {}; this.overlayAt = 0; this.liveDrawn = null; this.since = 0;
    const save = patch => actions.realityOptions?.(patch);
    const presetClick = event => { const button = event.target.closest('[data-reality-preset]'); const preset = button && REALITY_PRESETS.find(p => p[0] === button.dataset.realityPreset); if (preset) save({ realityFps: preset[2], realityQuality: preset[3] }); };
    ids['reality-presets'].onclick = presetClick; ids['reality-preset-grid'].onclick = presetClick;
    const dialog = ids['reality-settings'];
    ids['reality-settings-open'].onclick = () => dialog.showModal();
    ids['reality-settings-close'].onclick = () => dialog.close();
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    ids['reality-fps'].oninput = () => this.text('reality-fps-label', ids['reality-fps'].value + ' FPS');
    ids['reality-fps'].onchange = () => save({ realityFps: Number(ids['reality-fps'].value) });
    const quality = () => REALITY_QUALITIES[Number(ids['reality-quality'].value)] || REALITY_QUALITIES[1];
    ids['reality-quality'].oninput = () => this.text('reality-quality-label', quality()[1]);
    ids['reality-quality'].onchange = () => save({ realityQuality: quality()[0] });
  }
  text(id, value) { const e = this.ids[id]; if (e.textContent !== String(value)) e.textContent = value; }
  // Stage shape for the live render, rounded so window jitter does not rebuild the game's view.
  aspect() { const r = this.ids['reality-stage'].getBoundingClientRect(); return r.width && r.height ? Math.round(r.width / r.height * 4) / 4 : undefined; }
  // The travel line and turn chevrons over a live game frame, projected through the game camera.
  drawLiveOverlay(image, data, map, now) {
    if (now - this.overlayAt < 32) return; this.overlayAt = now;
    const canvas = this.ids['reality-overlay'], r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 1.5), cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, r.width, r.height);
    withTrafficCamera(liveOverlayCamera(r.width, r.height, image.width, image.height), () => {
      drawTravelPath(ctx, this.liveTravel, data, map, now, r.width, r.height, { start: 2.6 });
      drawRouteGuidance(ctx, map, r.width, r.height, now);
    });
  }
  syncControls(settings) {
    const ids = this.ids, fps = settings.realityFps ?? 12, quality = REALITY_QUALITIES.some(q => q[0] === settings.realityQuality) ? settings.realityQuality : 'balanced';
    const preset = realityPreset(fps, quality), index = REALITY_QUALITIES.findIndex(q => q[0] === quality);
    for (const group of ['reality-presets', 'reality-preset-grid']) ids[group].querySelectorAll('[data-reality-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.realityPreset === preset)));
    ids['reality-custom'].hidden = preset !== 'custom';
    const heavy = realityHeavy(fps, quality); ids['reality-warning'].hidden = !heavy; ids['reality-deck'].dataset.heavy = String(heavy);
    if (document.activeElement !== ids['reality-fps']) { ids['reality-fps'].value = fps; this.text('reality-fps-label', fps + ' FPS'); }
    if (document.activeElement !== ids['reality-quality']) { ids['reality-quality'].value = index; this.text('reality-quality-label', REALITY_QUALITIES[index][1]); }
  }
  update({ settings, data, map, rpm, speed, now }) {
    const ids = this.ids, connected = !!data.connected && !settings.demo;
    this.syncControls(settings);
    this.text('reality-speed', connected ? Math.round(speed) : '—');
    this.text('reality-unit', settings.units === 'kmh' ? 'KM/H' : 'MPH');
    this.text('reality-gear', connected ? (data.selectedGear || gearLabel(data.gear)) : '—');
    this.text('reality-rpm', connected ? `${(rpm / 1000).toFixed(1)}k rpm` : '— rpm');
    this.text('reality-drive-mode', connected ? (data.driveModeLabel || '') : '');
    this.text('reality-vehicle', connected ? (data.vehicleName || 'BeamNG vehicle') : 'BeamNG.drive');
    this.text('reality-fuel', connected && Number.isFinite(data.fuel) ? `Fuel ${Math.round(data.fuel * 100)}%` : 'Fuel —');
    const left = connected && !!data.lights?.left, right = connected && !!data.lights?.right;
    ids['reality-signal-left'].hidden = !left; ids['reality-signal-right'].hidden = !right;

    const clock = performance.now();
    if (!connected) this.since = 0; else if (!this.since) this.since = clock;
    const frame = globalThis.driveDeckChase, live = connected && !!frame && clock - frame.time < LIVE_STALE_MS;
    ids['reality-live'].hidden = !live; ids['reality-overlay'].hidden = !live; ids['reality-waiting'].hidden = live;
    if (live) {
      if (this.liveDrawn !== frame.image || ids['reality-live'].width === 0) { drawCover(ids['reality-live'], frame.image); this.liveDrawn = frame.image; }
      this.drawLiveOverlay(frame.image, data, map, now);
    } else this.liveDrawn = null;
    const { status, title, note } = realityStatus({ connected, live, liveFps: frame?.fps || 0, waitedMs: clock - this.since, heavy: realityHeavy(settings.realityFps ?? 12, settings.realityQuality), cost: live ? frame.cost : null });
    this.text('reality-status', status); this.text('reality-waiting-title', title); this.text('reality-note', note); ids['reality-note'].hidden = !note;
    ids['reality-deck'].dataset.render = live ? 'live' : 'waiting';
  }
}
