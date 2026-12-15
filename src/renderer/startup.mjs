// Startup moments: a time-of-day greeting when you first get into a car, and a gauge sweep
// (needles to the stop and back) when the car first spawns or its engine starts.
// Resetting with R keeps the same vehicle, so it never greets again; a short telemetry gap
// (Ctrl+R reload) does not either. Only a new vehicle, or coming back after a real break, does.

export function greetingFor(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  if (h >= 17 && h < 22) return 'Good evening';
  return 'Good night';
}

const SWEEP_MS = 1900, GREETING_MS = 3200, AWAY_MS = 10000, ENGINE_OFF_MS = 1500;
// Sweep shape: up to the stop, a short hold, then back down to the live value.
export function sweepLevel(t) {
  if (t < 0 || t >= SWEEP_MS) return 0;
  if (t < 750) { const x = t / 750; return 1 - (1 - x) ** 3; }
  if (t < 950) return 1;
  const x = (t - 950) / (SWEEP_MS - 950); return 1 - x * x * (3 - 2 * x);
}

export class StartupShow {
  constructor(host = null) { this.host = host; this.vehicle = null; this.lastSeen = -Infinity; this.engineOffSince = null; this.sweepAt = -Infinity; this.element = null; this.greetTimer = 0; }
  // Returns {rpm, speed} to show instead of the live values while a sweep runs, otherwise null.
  update({ data, now, rpm, speed, maxRpm, maxSpeed, enabled = true }) {
    if (!enabled) return null;
    // vehicleId is briefly null while telemetry catches up; only a known id counts.
    if (data.connected && data.vehicleId) {
      const vehicle = data.vehicleId;
      if (vehicle !== this.vehicle || now - this.lastSeen > AWAY_MS) { this.vehicle = vehicle; this.sweepAt = now; this.engineOffSince = null; this.greet(data); }
      this.lastSeen = now;
      // Engine start: off (near-zero rpm) for a moment, then running.
      const raw = data.rpm || 0;
      if (raw < 50) this.engineOffSince ??= now;
      else { if (raw > 300 && this.engineOffSince !== null && now - this.engineOffSince > ENGINE_OFF_MS && now - this.sweepAt > SWEEP_MS) this.sweepAt = now; this.engineOffSince = null; }
    }
    const level = sweepLevel(now - this.sweepAt);
    if (!level) return null;
    return { rpm: Math.max(rpm, level * maxRpm), speed: Math.max(speed, level * maxSpeed) };
  }
  greet(data) {
    if (!this.host) return;
    if (!this.element) {
      this.element = document.createElement('div'); this.element.className = 'deck-greeting'; this.element.setAttribute('role', 'status');
      this.element.innerHTML = '<strong></strong><span></span>'; this.host.append(this.element);
    }
    this.element.querySelector('strong').textContent = greetingFor();
    this.element.querySelector('span').textContent = data.vehicleName && !/^table:/.test(data.vehicleName) ? data.vehicleName : '';
    clearTimeout(this.greetTimer); this.element.hidden = false;
    this.element.classList.remove('show'); void this.element.offsetWidth; this.element.classList.add('show');
    // Hidden once faded out, so it costs nothing between greetings.
    this.greetTimer = setTimeout(() => { this.element.classList.remove('show'); this.greetTimer = setTimeout(() => { this.element.hidden = true; }, 600); }, GREETING_MS);
  }
}
