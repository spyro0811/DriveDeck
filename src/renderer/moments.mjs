// Moments: drift combos, stunt (jump) scoring and police chases, from the companion's live signals
// (data.moments, 10 per second). MomentTracker is the pure scoring; MomentsOverlay draws it on every
// deck, and the Era deck shows the same state in its own style.

const DRIFT_MIN_ANGLE = 12, DRIFT_MAX_ANGLE = 135, DRIFT_MIN_SPEED = 8; // degrees, m/s
const DRIFT_GRACE_MS = 1400;    // a combo survives a short straightening between slides
const DRIFT_STEP_MS = 2000;     // each 2 s of continuous drifting raises the multiplier
const DRIFT_MAX_MULT = 5, DRIFT_MIN_BANK = 300;
const STUNT_MIN_AIR = .6;       // seconds; shorter hops are not stunts
const LANDING_MS = 500;         // wait this long after touchdown before grading the landing
const RESULT_MS = 3200, OUTCOME_MS = 3500;
const BAIL_SPEED = 9;           // m/s impact at landing that counts as a crash

const fmt = n => Math.round(n).toLocaleString('en-US');
// Shortest signed difference between two angles in degrees.
const turn = (a, b) => { let d = b - a; while (d > 180) d -= 360; while (d < -180) d += 360; return d; };

export function landingGrade({ impactSpeed = 0, upright = true, bumped = false }) {
  if (!upright || impactSpeed >= BAIL_SPEED) return 'bailed';
  return bumped ? 'rough' : 'clean';
}
// Whole rotations, with half spins counted (a 180 is a trick too).
export function rotations({ yaw = 0, pitch = 0, roll = 0 }) {
  return { spin: Math.floor((Math.abs(yaw) + 30) / 180) * 180, flips: Math.floor((Math.abs(pitch) + 45) / 360), rolls: Math.floor((Math.abs(roll) + 45) / 360) };
}
export function stuntScore({ airTime, height, spin, flips, rolls, grade }) {
  if (grade === 'bailed') return 0;
  const base = airTime * 400 + height * 60 + (spin / 180) * 600 + (flips + rolls) * 1500;
  return Math.round(base * (grade === 'clean' ? 1.5 : 1));
}

export class MomentTracker {
  constructor() { this.reset(); }
  reset() {
    this.last = null; this.lastNow = null; this.impact = null;
    this.drift = { active: false, angle: 0, points: 0, mult: 1, chainStart: 0, lastActive: 0, banked: null };
    this.stunt = { active: false, airTime: 0, height: 0, turned: { yaw: 0, pitch: 0, roll: 0 }, landedAt: null, landing: null, result: null };
    this.pursuit = { active: false, level: 0, evade: 0, arrest: 0, sight: 0, units: [], score: 0, near: Infinity, outcome: null };
    this.cinematic = null;
  }
  // m: data.moments (or null when there is no live signal). Returns the current state.
  update(m, now) {
    const dt = this.lastNow === null ? 0 : Math.min(250, Math.max(0, now - this.lastNow)); this.lastNow = now;
    if (!m) { this.cinematic = null; this.endDrift(now, false); this.drift.active = false; this.stunt.active = false; this.pursuit.active = false; this.last = null; return this.state(now); }
    const impacted = this.impact !== null && m.impact > this.impact; this.impact = m.impact;
    this.cinematic = m.cinematic || null;
    this.stepStunt(m, now, impacted);
    this.stepDrift(m, now, dt, impacted);
    this.stepPursuit(m, now);
    this.last = m;
    return this.state(now);
  }
  stepDrift(m, now, dt, impacted) {
    const d = this.drift, angle = Math.abs(m.drift);
    const sliding = !m.air && m.speed >= DRIFT_MIN_SPEED && angle >= DRIFT_MIN_ANGLE && angle <= DRIFT_MAX_ANGLE;
    if (impacted && d.points > 0) { this.endDrift(now, true); return; }
    d.angle = m.drift;
    if (sliding) {
      // The multiplier builds over the whole combo, including short straights between slides.
      if (!d.points) d.chainStart = now;
      d.active = true; d.lastActive = now;
      d.mult = Math.min(DRIFT_MAX_MULT, 1 + Math.floor((now - d.chainStart) / DRIFT_STEP_MS));
      d.points += dt / 1000 * Math.min(angle, 60) * m.speed * .5 * d.mult;
    } else {
      d.active = false;
      if (d.points && now - d.lastActive > DRIFT_GRACE_MS) this.endDrift(now, false);
    }
  }
  endDrift(now, failed) {
    const d = this.drift;
    if (d.points >= DRIFT_MIN_BANK || (failed && d.points > 0)) d.banked = { points: Math.round(d.points), failed, at: now };
    d.points = 0; d.mult = 1; d.active = false;
  }
  stepStunt(m, now, impacted) {
    const s = this.stunt, prev = this.last;
    if (m.air) {
      if (!s.active) { s.active = true; s.turned = { yaw: 0, pitch: 0, roll: 0 }; s.landedAt = null; s.landing = null; }
      else if (prev) for (const k of ['yaw', 'pitch', 'roll']) s.turned[k] += turn(prev[k], m[k]);
      s.airTime = m.airTime; s.height = m.height;
      return;
    }
    if (s.active) { s.active = false; s.landedAt = now; s.landing = { impactSpeed: 0, bumped: false, upright: true, airTime: s.airTime, height: s.height, turned: { ...s.turned } }; }
    if (s.landing) {
      if (impacted) { s.landing.bumped = true; s.landing.impactSpeed = Math.max(s.landing.impactSpeed, m.impactSpeed); }
      s.landing.upright &&= m.upright;
      if (now - s.landedAt >= LANDING_MS) {
        const l = s.landing; s.landing = null;
        if (l.airTime >= STUNT_MIN_AIR) {
          const grade = landingGrade(l), r = rotations(l.turned);
          s.result = { airTime: l.airTime, height: l.height, ...r, grade, score: stuntScore({ airTime: l.airTime, height: l.height, ...r, grade }), at: now };
        }
      }
    }
  }
  stepPursuit(m, now) {
    const p = this.pursuit, q = m.pursuit;
    if (q && q.mode !== 0) {
      if (q.mode < 0 && p.level >= 0 && p.active) p.outcome = { kind: 'busted', at: now };
      p.active = q.mode > 0; p.level = q.mode; p.evade = q.evade; p.arrest = q.arrest; p.sight = q.sight; p.units = q.units; p.score = q.score;
      p.near = q.units.reduce((best, u) => Math.min(best, Math.hypot(u.x, u.y)), Infinity);
      if (q.mode < 0) p.active = false;
      return;
    }
    // The chase ended without an arrest: escaped if the evade timer was running.
    if (p.active) p.outcome = { kind: p.evade > .3 || p.sight < .2 ? 'evaded' : 'ended', at: now };
    p.active = false; p.level = 0; p.units = []; p.near = Infinity; p.evade = 0; p.arrest = 0;
  }
  state(now) {
    const fresh = (x, ms) => x && now - x.at < ms ? x : null;
    return {
      cinematic: this.cinematic,
      drift: { ...this.drift, banked: fresh(this.drift.banked, RESULT_MS) },
      stunt: { ...this.stunt, result: fresh(this.stunt.result, RESULT_MS) },
      pursuit: { ...this.pursuit, outcome: fresh(this.pursuit.outcome, OUTCOME_MS) },
    };
  }
}

// One-line messages for the overlay and the Era deck (kind drives colour; text is what is shown).
export function momentMessage(state) {
  const { drift, stunt, pursuit } = state;
  if (pursuit.outcome?.kind === 'busted') return { kind: 'busted', title: 'BUSTED', detail: 'The chase is over' };
  if (pursuit.outcome?.kind === 'evaded') return { kind: 'evaded', title: 'EVADED', detail: 'You lost them' };
  if (stunt.active && stunt.airTime >= .3) return { kind: 'air', title: `AIR ${stunt.airTime.toFixed(1)} s`, detail: `${stunt.height.toFixed(1)} m high` };
  // A combo in progress is live action: it wins over the last landing's score.
  if (drift.points > 0) return { kind: 'drift', title: `DRIFT ×${drift.mult}`, detail: fmt(drift.points) };
  if (stunt.result) { const r = stunt.result, tricks = [r.spin ? `${r.spin}°` : '', r.flips ? `${r.flips} flip${r.flips > 1 ? 's' : ''}` : '', r.rolls ? `${r.rolls} roll${r.rolls > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    return r.grade === 'bailed' ? { kind: 'bailed', title: 'BAILED', detail: `${r.airTime.toFixed(1)} s air${tricks ? ' · ' + tricks : ''}` }
      : { kind: 'stunt', title: `${r.grade === 'clean' ? 'CLEAN LANDING' : 'ROUGH LANDING'} +${fmt(r.score)}`, detail: [`${r.airTime.toFixed(1)} s`, `${r.height.toFixed(1)} m`, tricks].filter(Boolean).join(' · ') }; }
  if (drift.banked) return drift.banked.failed ? { kind: 'wrecked', title: 'WRECKED', detail: `${fmt(drift.banked.points)} lost` } : { kind: 'banked', title: `+${fmt(drift.banked.points)}`, detail: 'DRIFT' };
  return null;
}

const RADAR_RANGE = 200; // metres to the radar edge
export class MomentsOverlay {
  constructor(host) {
    this.host = host; this.el = null; this.lastKey = '';
  }
  build() {
    const el = document.createElement('div'); el.className = 'moments'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="moments-letterbox"><i></i><i></i><span>SLOW MOTION</span></div><div class="moments-lights"></div>
      <div class="moments-banner"><strong></strong><span></span><div class="moments-angle"><i></i></div></div>
      <div class="moments-radar"><svg viewBox="-100 -100 200 200"><circle r="96" class="ring"/><circle r="64" class="ring"/><circle r="32" class="ring"/><path d="M0 -96V96M-96 0H96" class="cross"/><g class="sweep"><path d="M0 0L0 -96A96 96 0 0 1 40 -87Z"/></g><g class="units"></g><path d="M0 -7L5 6 0 3 -5 6Z" class="me"/></svg>
        <div class="moments-heat"></div><div class="moments-bars"><label>EVADE<i class="evade"><b></b></i></label><label>ARREST<i class="arrest"><b></b></i></label></div></div>`;
    this.host.append(el); this.el = el;
    this.$ = s => el.querySelector(s);
  }
  // hidden: the deck shows moments itself (Era) or overlays are switched off.
  update(state, { hidden = false } = {}) {
    if (!this.el) { if (hidden || (!state.cinematic && !momentMessage(state) && !state.pursuit.active && !state.pursuit.outcome)) return; this.build(); }
    const el = this.el;
    el.hidden = hidden; if (hidden) return;
    el.dataset.cinematic = state.cinematic || '';
    const msg = momentMessage(state), banner = this.$('.moments-banner');
    banner.hidden = !msg;
    if (msg) {
      banner.dataset.kind = msg.kind;
      const key = msg.kind + msg.title + msg.detail;
      if (key !== this.lastKey) { this.lastKey = key; this.$('.moments-banner strong').textContent = msg.title; this.$('.moments-banner span').textContent = msg.detail; }
      const bar = this.$('.moments-angle'); bar.hidden = msg.kind !== 'drift';
      if (msg.kind === 'drift') bar.firstChild.style.transform = `translateX(${Math.max(-50, Math.min(50, state.drift.angle / 90 * 50))}px)`;
    } else this.lastKey = '';
    const p = state.pursuit, radar = this.$('.moments-radar');
    radar.hidden = !p.active;
    el.dataset.police = p.active && p.near < 60 ? 'near' : '';
    if (p.active) {
      this.$('.moments-heat').textContent = '★'.repeat(Math.max(1, Math.min(5, p.level))) + '☆'.repeat(Math.max(0, 3 - p.level));
      this.$('.moments-bars .evade b').style.width = `${Math.round(p.evade * 100)}%`;
      this.$('.moments-bars .arrest b').style.width = `${Math.round(p.arrest * 100)}%`;
      this.$('.moments-radar .units').innerHTML = p.units.map(u => { const d = Math.hypot(u.x, u.y), k = d > RADAR_RANGE ? RADAR_RANGE / d : 1;
        return `<circle cx="${(u.x * k / RADAR_RANGE * 96).toFixed(1)}" cy="${(-u.y * k / RADAR_RANGE * 96).toFixed(1)}" r="${d > RADAR_RANGE ? 3 : 5}"/>`; }).join('');
    }
  }
}
