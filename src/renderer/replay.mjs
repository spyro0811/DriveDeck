// Crash cam on DriveDeck: while a crash or a big jump plays out, the companion renders it from a
// cinematic angle (the game itself keeps your camera) and DriveDeck shows it live over the deck.
// Frames arrive tagged with their shot; when they stop, the view fades back to the deck.
const END_MS = 700;      // no new frame for this long: the shot is over
const FADE_MS = 300;
const MAX_MS = 12000;    // a stuck shot never covers the deck for long

export class CrashCamView {
  constructor(host) { this.host = host; this.el = null; this.shot = null; }
  build() {
    const el = document.createElement('div'); el.className = 'replay'; el.hidden = true; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<canvas></canvas><div class="replay-vignette"></div><i class="replay-bar"></i><i class="replay-bar"></i><div class="replay-label"><b></b><span>CRASH CAM · LIVE</span></div>';
    this.host.append(el); this.el = el; this.canvas = el.querySelector('canvas'); this.ctx = this.canvas.getContext('2d'); this.title = el.querySelector('b');
  }
  clear() {
    this.shot?.image?.close?.(); this.shot = null;
    if (this.el) { this.el.hidden = true; this.el.classList.remove('on'); this.el.style.opacity = ''; }
  }
  // frame: {image, shot (id), kind ('crash' | 'jump'), t (seconds into the shot)}
  add(frame, now = performance.now()) {
    if (!frame?.image || !Number.isInteger(frame.shot)) { frame?.image?.close?.(); return; }
    if (this.shot && this.shot.id === frame.shot && frame.t < this.shot.t) { frame.image.close?.(); return; }
    if (!this.shot || this.shot.id !== frame.shot) { this.clear(); this.shot = { id: frame.shot, kind: frame.kind, start: now }; }
    this.shot.image?.close?.();
    Object.assign(this.shot, { image: frame.image, t: frame.t, at: now, drawn: false });
  }
  get playing() { return !!this.shot; }
  update(now, { enabled = true } = {}) {
    const s = this.shot; if (!s) return;
    if (!enabled) { this.clear(); return; }
    const quiet = now - s.at;
    if (quiet > END_MS + FADE_MS || now - s.start > MAX_MS) { this.clear(); return; }
    if (!this.el) this.build();
    this.el.hidden = false; this.el.classList.add('on');
    this.el.style.opacity = quiet > END_MS ? String(Math.max(0, 1 - (quiet - END_MS) / FADE_MS)) : '';
    this.title.textContent = s.kind === 'jump' ? 'BIG AIR' : 'CRASH';
    const c = this.canvas, dpr = Math.min(2, globalThis.devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; s.drawn = false; }
    if (s.drawn || !w || !h) return;
    // Cover the window, cropping the frame's edges rather than leaving bars.
    const image = s.image, scale = Math.max(w / image.width, h / image.height), dw = image.width * scale, dh = image.height * scale;
    this.ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh); s.drawn = true;
  }
}

export const CRASH_CAM_QUALITIES = [['low', 'Low'], ['balanced', 'Balanced'], ['high', 'High'], ['ultra', 'Ultra'], ['max', 'Max']];
// On/off pill and settings button for the mini player at the bottom of every deck; the arrow tucks them away.
export const crashCamButtons = icon => `<span class="crash-cam-control" id="crash-cam-control" data-collapsed="false"><button id="crash-cam-collapse" class="crash-cam-arrow" aria-expanded="true" aria-controls="crash-cam-parts" aria-label="Hide crash cam controls" title="Hide crash cam controls">${icon('chevron')}</button><span class="crash-cam-parts" id="crash-cam-parts"><button id="crash-cam-toggle" class="crash-cam-pill" aria-pressed="true" title="Crash cam on or off"><i></i>CRASH CAM</button><button id="crash-cam-open" class="crash-cam-gear" aria-haspopup="dialog" aria-label="Crash cam settings">${icon('settings')}</button></span></span>`;
export const crashCamDialog = icon => `<dialog id="crash-cam-settings" class="reality-settings crash-cam-settings">
  <header><div><small>CRASH CAM</small><h2>Settings</h2></div><button id="crash-cam-close" aria-label="Close crash cam settings">${icon('close')}</button></header>
  <section><p>Big crashes and big jumps cut to a cinematic camera that keeps the car in view, moving if a building or anything else gets in the way.</p>
   <label class="crash-cam-row">Crash cam<input id="crash-cam-on" type="checkbox"></label>
   <label>Plays<select id="crash-cam-target"><option value="app">On DriveDeck · live, the game keeps your camera</option><option value="game">In the game · slow motion, takes the game camera</option><option value="both">Both</option></select></label>
   <label class="crash-cam-row">Crashes<input id="crash-cam-crashes" type="checkbox"></label>
   <label class="crash-cam-row">Big jumps<input id="crash-cam-jumps" type="checkbox"></label>
  </section>
  <section id="crash-cam-render"><h3>Live view on DriveDeck</h3><p>BeamNG renders the shot while it plays, so higher settings cost more game frame rate during a crash.</p>
   <label>Frame rate <b id="crash-cam-fps-label">30 FPS</b><input id="crash-cam-fps" type="range" min="10" max="60" step="1"></label>
   <label>Quality <b id="crash-cam-quality-label">High</b><input id="crash-cam-quality" type="range" min="0" max="${CRASH_CAM_QUALITIES.length - 1}" step="1"></label>
  </section>
</dialog>`;

// The controls above, shared by the desktop app and the phone dashboard.
// The pill and the settings change the PC's settings (the phone sends them over); the arrow is per screen.
export const crashCamOn = s => s.crashCam !== false && (s.cinematicCrashes !== false || s.cinematicJumps !== false);
const byId = id => document.getElementById(id);
export function syncCrashCamControls(s) {
  const qi = Math.max(0, CRASH_CAM_QUALITIES.findIndex(([id]) => id === (s.cinematicQuality || 'high'))), fps = s.cinematicFps ?? 30;
  const set = (id, key, value) => { const e = byId(id); if (e && document.activeElement !== e && e[key] !== value) e[key] = value; };
  const text = (id, value) => { const e = byId(id); if (e && e.textContent !== value) e.textContent = value; };
  byId('crash-cam-toggle')?.setAttribute('aria-pressed', String(crashCamOn(s)));
  const tucked = s.crashCamCollapsed === true, arrow = byId('crash-cam-collapse'), label = tucked ? 'Show crash cam controls' : 'Hide crash cam controls';
  if (arrow && arrow.title !== label) { byId('crash-cam-control').dataset.collapsed = String(tucked); arrow.setAttribute('aria-expanded', String(!tucked)); arrow.title = label; arrow.setAttribute('aria-label', label); }
  set('crash-cam-on', 'checked', s.crashCam !== false); set('crash-cam-target', 'value', s.cinematicTarget || 'app');
  set('crash-cam-crashes', 'checked', s.cinematicCrashes !== false); set('crash-cam-jumps', 'checked', s.cinematicJumps !== false);
  set('crash-cam-fps', 'value', String(fps)); set('crash-cam-quality', 'value', String(qi));
  if (document.activeElement !== byId('crash-cam-fps')) text('crash-cam-fps-label', `${fps} FPS`);
  if (document.activeElement !== byId('crash-cam-quality')) text('crash-cam-quality-label', CRASH_CAM_QUALITIES[qi][1]);
  byId('crash-cam-render')?.classList.toggle('muted', (s.cinematicTarget || 'app') === 'game');
}
// settings(): the current settings; save(patch): applies a change.
export function bindCrashCamControls(settings, save) {
  const dialog = byId('crash-cam-settings');
  byId('crash-cam-toggle').onclick = () => { const s = settings(), on = !crashCamOn(s);
    save(on ? { crashCam: true, ...(s.cinematicCrashes === false && s.cinematicJumps === false ? { cinematicCrashes: true, cinematicJumps: true } : {}) } : { crashCam: false }); };
  byId('crash-cam-collapse').onclick = () => save({ crashCamCollapsed: settings().crashCamCollapsed !== true });
  byId('crash-cam-open').onclick = () => { syncCrashCamControls(settings()); dialog.showModal(); };
  byId('crash-cam-close').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  byId('crash-cam-on').onchange = e => save({ crashCam: e.target.checked });
  byId('crash-cam-target').onchange = e => save({ cinematicTarget: e.target.value });
  byId('crash-cam-crashes').onchange = e => save({ cinematicCrashes: e.target.checked });
  byId('crash-cam-jumps').onchange = e => save({ cinematicJumps: e.target.checked });
  byId('crash-cam-fps').oninput = e => { byId('crash-cam-fps-label').textContent = `${e.target.value} FPS`; };
  byId('crash-cam-fps').onchange = e => save({ cinematicFps: Number(e.target.value) });
  byId('crash-cam-quality').oninput = e => { byId('crash-cam-quality-label').textContent = CRASH_CAM_QUALITIES[Number(e.target.value)][1]; };
  byId('crash-cam-quality').onchange = e => save({ cinematicQuality: CRASH_CAM_QUALITIES[Number(e.target.value)][0] });
}