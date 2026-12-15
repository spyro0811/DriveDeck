// Era deck: a cockpit that matches the age of your car. The companion sends the model years of the
// current vehicle (BeamNG's own vehicle info); the deck picks the matching era, or you choose one.
// Every era also shows drifts, stunts and police chases in its own style. All artwork is original.
//
// Each era is two stacked SVGs on the same 1600×420 grid: the instrument artwork (bezels, printed
// faces, textures) is drawn once, and only the live layer above it (needles, readouts, lamps, glass)
// repaints while you drive.
import { clamp, gearLabel } from './model.mjs';
import { momentMessage } from './moments.mjs';

export const ERAS = [
  ['chrome', 'Chrome', '1950s–60s'],
  ['seventies', 'Seventies', '1970s'],
  ['digital', 'Digital', '1980s'],
  ['nineties', 'Nineties', '1990s–2000s'],
  ['modern', 'Modern', '2010s+'],
];
// The era a car belongs to, from the first year it was made.
export function eraForYears(years) {
  if (!years || !Number.isFinite(years.min)) return null;
  const y = years.min;
  return y < 1970 ? 'chrome' : y < 1980 ? 'seventies' : y < 1990 ? 'digital' : y < 2010 ? 'nineties' : 'modern';
}
export function resolveEra(mode, years) {
  if (ERAS.some(([id]) => id === mode)) return { era: mode, auto: false };
  return { era: eraForYears(years) || 'modern', auto: true, detected: !!eraForYears(years) };
}
export const yearsLabel = y => !y ? '' : y.min === y.max ? String(y.min) : `${y.min}–${y.max}`;

const P = n => +n.toFixed(1);
const pt = (cx, cy, r, deg) => [P(cx + Math.cos(deg * Math.PI / 180) * r), P(cy + Math.sin(deg * Math.PI / 180) * r)];
const arc = (cx, cy, r, a, b) => { const [x1, y1] = pt(cx, cy, r, a), [x2, y2] = pt(cx, cy, r, b); return `M${x1} ${y1}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
const range = (n, step = 1) => Array.from({ length: n + 1 }, (_, i) => i * step);

// Printed dial: fine minor ticks, longer half ticks, major ticks with numerals, between angles a and b
// (degrees clockwise from +x). red: fraction of the sweep from which ticks and numerals turn red.
function dial(cx, cy, r, a, b, labels, { minor = 4, cls = '', red = 1, numR = 44, len = [8, 13, 22] } = {}) {
  let out = ''; const steps = (labels.length - 1) * minor;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, deg = a + (b - a) * t, major = i % minor === 0, half = !major && minor % 2 === 0 && i % (minor / 2) === 0, hot = t > red + 1e-9;
    const [x1, y1] = pt(cx, cy, r - len[major ? 2 : half ? 1 : 0], deg), [x2, y2] = pt(cx, cy, r, deg);
    out += `<path d="M${x1} ${y1}L${x2} ${y2}" class="${cls}tick${major ? ' major' : half ? ' half' : ''}${hot ? ' hot' : ''}"/>`;
    if (major) { const [x, y] = pt(cx, cy, r - numR, deg); out += `<text x="${x}" y="${y}" class="${cls}num${hot ? ' hot' : ''}" dominant-baseline="central">${labels[i / minor]}</text>`; }
  }
  return out;
}
// Shared materials for one era (ids are prefixed, all eras live in one document).
const materials = p => `
  <linearGradient id="${p}-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbfcfd"/><stop offset=".2" stop-color="#c4c9cf"/><stop offset=".46" stop-color="#5a6067"/><stop offset=".54" stop-color="#dde1e5"/><stop offset=".78" stop-color="#7b8188"/><stop offset="1" stop-color="#f1f3f5"/></linearGradient>
  <linearGradient id="${p}-metal-v" x2="0" y2="1"><stop offset="0" stop-color="#f7f8f9"/><stop offset=".35" stop-color="#b8bec5"/><stop offset=".5" stop-color="#5d636a"/><stop offset=".62" stop-color="#d4d8dc"/><stop offset="1" stop-color="#868c93"/></linearGradient>
  <radialGradient id="${p}-rim"><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset=".95" stop-color="#000" stop-opacity=".32"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient>
  <linearGradient id="${p}-glare" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <radialGradient id="${p}-cap" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#a4aab0"/><stop offset="1" stop-color="#22252a"/></radialGradient>
  <filter id="${p}-shadow" x="-60%" y="-60%" width="220%" height="220%"><feDropShadow dx="3" dy="7" stdDeviation="3.5" flood-color="#000" flood-opacity=".55"/></filter>
  <filter id="${p}-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
  <filter id="${p}-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .9 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <filter id="${p}-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
// A gauge pod: recess shadow, metal bezel, dark lip, printed face with a little grain, and the
// shading where the face meets the bezel.
function pod(p, cx, cy, r, { face, ring = `url(#${p}-metal)`, ringW = 10, cup = 16, grain = .18 }) {
  return `<circle cx="${cx}" cy="${cy + 5}" r="${r + ringW + cup}" fill="#000" opacity=".6" filter="url(#${p}-soft)"/>
    <circle cx="${cx}" cy="${cy}" r="${r + ringW}" fill="${ring}"/><circle cx="${cx}" cy="${cy}" r="${r + ringW}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 2}" fill="#070707"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${face}"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff" filter="url(#${p}-grain)" opacity="${grain}"/>`;
}
const rim = (p, cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${p}-rim)"/>`;
// Glass over a dial: a soft crescent of reflected light along the top.
function glare(p, cx, cy, r, o = 1) {
  const [x1, y1] = pt(cx, cy, r * .95, 205), [x2, y2] = pt(cx, cy, r * .95, 325);
  return `<path d="M${x1} ${y1}A${P(r * .95)} ${P(r * .95)} 0 0 1 ${x2} ${y2}A${P(r * 1.55)} ${P(r * 1.55)} 0 0 0 ${x1} ${y1}Z" fill="url(#${p}-glare)" opacity="${o}"/>`;
}
// A tapered needle with a counterweight tail, drawn pointing up; its shadow stays put while it turns.
function needle(p, id, cx, cy, len, { fill, w = 8, tail = .2, tip = 1.6 }) {
  const t = len * tail;
  const d = `M${P(cx - w / 2)} ${P(cy + t)}L${P(cx - w * .34)} ${cy}L${P(cx - tip / 2)} ${P(cy - len)}L${P(cx + tip / 2)} ${P(cy - len)}L${P(cx + w * .34)} ${cy}L${P(cx + w / 2)} ${P(cy + t)}Z`;
  return `<g filter="url(#${p}-shadow)"><g id="${id}"><path d="${d}" fill="${fill}"/><path d="M${cx} ${P(cy + t * .8)}L${cx} ${P(cy - len + 4)}" stroke="#fff" stroke-opacity=".28" stroke-width="1"/></g></g>`;
}
const cap = (p, cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${p}-cap)"/><circle cx="${cx}" cy="${cy}" r="${P(r * .3)}" fill="#111" opacity=".55"/>`;

// Seven-segment digits for the Digital era (a b c d e f g).
const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', P: 'abefg', R: 'eg', N: 'ceg', D: 'bcdeg', '-': 'g', ' ': '' };
function segDigit(id, x, y, w, h) {
  const t = w * .17, g = t * .3, hh = h / 2, sk = w * .08; // slight italic slant, like real VFD glass
  const H = (yy) => `M${x + t / 2 + g} ${yy}l${t / 2} ${-t / 2}h${w - 2 * t - 2 * g}l${t / 2} ${t / 2}l${-t / 2} ${t / 2}h${-(w - 2 * t - 2 * g)}Z`;
  const V = (xx, yy) => `M${xx} ${yy + t / 2 + g}l${t / 2} ${t / 2}v${hh - 2 * t - 2 * g}l${-t / 2} ${t / 2}l${-t / 2} ${-t / 2}v${-(hh - 2 * t - 2 * g)}Z`;
  const shapes = { a: H(y + t / 2), g: H(y + hh), d: H(y + h - t / 2), f: V(x + t / 2, y), b: V(x + w - t / 2, y), e: V(x + t / 2, y + hh - t / 2), c: V(x + w - t / 2, y + hh - t / 2) };
  return `<g id="${id}" class="seg" transform="matrix(1 0 ${P(-sk / h)} 1 ${P(sk * (y + h) / h)} 0)">${Object.entries(shapes).map(([k, d]) => `<path d="${d}" data-seg="${k}"/>`).join('')}</g>`;
}
function setDigit(group, char) { const on = SEGMENTS[char] ?? ''; for (const p of group.children) p.classList.toggle('on', on.includes(p.dataset.seg)); }

// The chrome ribbon speedometer's scale spans this run (x and width, in grid units).
const RIBBON_X = 432, RIBBON_W = 736;
const PRNDL_X = gi => 692 + gi * 54;

const faces = {
  chrome: {
    back: () => `<defs>${materials('ec')}
      <linearGradient id="ec-paint" x2="0" y2="1"><stop offset="0" stop-color="#2f7470"/><stop offset=".55" stop-color="#1c4f4b"/><stop offset="1" stop-color="#0f3230"/></linearGradient>
      <linearGradient id="ec-gloss" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <radialGradient id="ec-face" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#f8f1df"/><stop offset=".78" stop-color="#ece1c6"/><stop offset="1" stop-color="#d1bf94"/></radialGradient>
      <linearGradient id="ec-card" x2="0" y2="1"><stop offset="0" stop-color="#f7efdc"/><stop offset="1" stop-color="#ddcfac"/></linearGradient>
      <filter id="ec-brush" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".0015 .8" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1.4 -.55"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>
      <rect x="12" y="34" width="1576" height="352" rx="176" fill="url(#ec-metal-v)"/>
      <rect x="22" y="44" width="1556" height="332" rx="166" fill="url(#ec-paint)"/>
      <rect x="22" y="44" width="1556" height="332" rx="166" fill="#fff" filter="url(#ec-grain)" opacity=".07"/>
      <rect x="22" y="44" width="1556" height="332" rx="166" fill="url(#ec-gloss)"/>
      ${pod('ec', 210, 210, 136, { face: 'url(#ec-face)', ringW: 12 })}
      ${dial(210, 210, 128, 135, 405, range(8), { cls: 'c-', red: .8, numR: 38 })}${rim('ec', 210, 210, 136)}
      <text x="210" y="268" class="c-cap">R.P.M.</text><text x="210" y="290" class="c-sub">× 1000</text>
      ${pod('ec', 1390, 210, 136, { face: 'url(#ec-face)', ringW: 12 })}
      ${dial(1390, 210, 116, 205, 335, ['E', '', '½', '', 'F'], { cls: 'c-', minor: 2, numR: 30 })}${dial(1390, 210, 116, 155, 25, ['C', '', '', '', 'H'], { cls: 'c-', minor: 2, numR: 30, red: .74 })}
      ${rim('ec', 1390, 210, 136)}<text x="1390" y="170" class="c-cap">FUEL</text><text x="1390" y="264" class="c-cap">TEMP</text>
      <rect x="384" y="86" width="832" height="140" rx="32" fill="url(#ec-metal-v)"/><rect x="384" y="86" width="832" height="140" rx="32" fill="#fff" filter="url(#ec-brush)" opacity=".5"/>
      <rect x="384.5" y="86.5" width="831" height="139" rx="32" fill="none" stroke="#000" stroke-opacity=".4"/>
      <rect x="402" y="102" width="796" height="108" rx="16" fill="#0c0a07"/>
      <rect x="412" y="110" width="776" height="42" rx="6" fill="url(#ec-card)"/><rect x="412" y="110" width="776" height="42" rx="6" fill="#fff" filter="url(#ec-grain)" opacity=".16"/>
      <g id="era-chrome-mph">${range(14).map(i => `<text x="${P(RIBBON_X + i * RIBBON_W / 14)}" y="139" class="c-rnum">${i * 10}</text>`).join('')}</g>
      <g id="era-chrome-kmh" style="display:none">${range(11).map(i => `<text x="${P(RIBBON_X + i * RIBBON_W / 11)}" y="139" class="c-rnum">${i * 20}</text>`).join('')}</g>
      <rect x="412" y="156" width="776" height="46" rx="6" fill="#16120c"/>
      ${range(28).map(i => `<path d="M${P(RIBBON_X + i * RIBBON_W / 28)} 156v${i % 2 ? 5 : 9}" class="c-rtick"/>`).join('')}
      <rect x="644" y="258" width="312" height="62" rx="14" fill="url(#ec-metal-v)"/><rect x="652" y="266" width="296" height="46" rx="9" fill="#0d0b08"/>
      <circle cx="470" cy="296" r="21" fill="url(#ec-metal)"/><circle cx="470" cy="296" r="15" fill="#140606"/><text x="470" y="340" class="c-label">PURSUIT</text>
      <circle cx="1130" cy="296" r="21" fill="url(#ec-metal)"/><circle cx="1130" cy="296" r="15" fill="#05091a"/><text x="1130" y="340" class="c-label">BEAM</text>`,
    live: () => `<defs><linearGradient id="ec-ribbon" x2="0" y2="1"><stop offset="0" stop-color="#ff8a66"/><stop offset=".4" stop-color="#d8241a"/><stop offset="1" stop-color="#6e0904"/></linearGradient>
      <linearGradient id="ec-tube" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".3" stop-color="#fff" stop-opacity=".04"/><stop offset=".85" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".14"/></linearGradient>
      <linearGradient id="ec-needle" x1="0" x2="1"><stop offset="0" stop-color="#e2412c"/><stop offset=".5" stop-color="#b3200f"/><stop offset=".51" stop-color="#7c1206"/><stop offset="1" stop-color="#9e1a0b"/></linearGradient>
      <linearGradient id="ec-black" x1="0" x2="1"><stop offset="0" stop-color="#3d3a36"/><stop offset=".5" stop-color="#1a1816"/><stop offset=".51" stop-color="#050505"/><stop offset="1" stop-color="#151413"/></linearGradient></defs>
      <rect id="era-chrome-ribbon" x="${RIBBON_X}" y="162" width="0" height="34" rx="3" fill="url(#ec-ribbon)" filter="url(#ec-glow)"/>
      <rect x="412" y="156" width="776" height="46" rx="6" fill="url(#ec-tube)"/>
      <rect x="402" y="102" width="796" height="54" rx="16" fill="url(#ec-glare)" opacity=".55"/>
      ${needle('ec', 'era-chrome-rpm-needle', 210, 210, 118, { fill: 'url(#ec-needle)', w: 9 })}${cap('ec', 210, 210, 15)}${glare('ec', 210, 210, 136)}
      ${needle('ec', 'era-chrome-fuel-needle', 1390, 210, 100, { fill: 'url(#ec-black)', w: 7, tail: .12 })}${needle('ec', 'era-chrome-temp-needle', 1390, 210, 100, { fill: 'url(#ec-black)', w: 7, tail: .12 })}
      ${cap('ec', 1390, 210, 15)}${glare('ec', 1390, 210, 136)}
      <text x="800" y="244" class="c-unit" id="era-chrome-unit">MILES PER HOUR</text>
      <g id="era-chrome-prndl">${['P', 'R', 'N', 'D', 'L'].map((g, i) => `<text x="${PRNDL_X(i)}" y="301" data-gear="${g}" class="c-gear">${g}</text>`).join('')}</g>
      <path id="era-chrome-pointer" d="M-8 268h16l-8 9Z" fill="#ff3b22" filter="url(#ec-glow)" transform="translate(-100 0)"/>
      <circle cx="470" cy="296" r="15" class="jewel red police" id="era-chrome-police"/><circle cx="1130" cy="296" r="15" class="jewel blue" id="era-chrome-hi"/>
      <ellipse cx="465" cy="290" rx="7" ry="4" fill="#fff" opacity=".45"/><ellipse cx="1125" cy="290" rx="7" ry="4" fill="#fff" opacity=".45"/>
      <text x="800" y="356" class="c-moment" id="era-chrome-moment"></text>`,
  },
  seventies: {
    back: () => `<defs>${materials('es')}
      <filter id="es-wood" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".0016 .022" numOctaves="3" seed="11" result="n"/>
        <feColorMatrix in="n" values="1.35 0 0 0 -.28  .72 0 0 0 -.17  .3 0 0 0 -.08  0 0 0 0 1" result="w"/>
        <feTurbulence type="fractalNoise" baseFrequency=".003 .6" numOctaves="3" seed="4" result="g"/><feColorMatrix in="g" values="0 0 0 0 .1 0 0 0 0 .05 0 0 0 0 .02 -2.6 0 0 0 1.6" result="lines"/>
        <feComposite in="lines" in2="w" operator="over" result="all"/><feComposite in="all" in2="SourceGraphic" operator="in"/></filter>
      <pattern id="es-stripes" width="1600" height="41" patternUnits="userSpaceOnUse"><rect width="1600" height="41" fill="#6e3f1b"/>
        <rect y="2" width="1600" height="1.6" fill="#2e1606" opacity=".75"/><rect y="6" width="1600" height="5" fill="#8a552a" opacity=".55"/><rect y="13" width="1600" height="1" fill="#2a1405" opacity=".85"/>
        <rect y="17" width="1600" height="7" fill="#57300f" opacity=".5"/><rect y="26" width="1600" height="2.4" fill="#331908" opacity=".7"/><rect y="31" width="1600" height="4" fill="#94602f" opacity=".4"/><rect y="37" width="1600" height="1.2" fill="#2a1405" opacity=".8"/></pattern>
      <filter id="es-warp" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".0021 .011" numOctaves="2" seed="9" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="90" xChannelSelector="R" yChannelSelector="G"/></filter>
      <clipPath id="es-clip"><rect x="8" y="24" width="1584" height="372" rx="38"/></clipPath>
      <linearGradient id="es-lacquer" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>
      <radialGradient id="es-face" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#1f1f1f"/><stop offset=".85" stop-color="#0b0b0b"/><stop offset="1" stop-color="#030303"/></radialGradient></defs>
      <g clip-path="url(#es-clip)"><rect x="-40" y="-20" width="1680" height="460" fill="url(#es-stripes)" filter="url(#es-warp)"/></g>
      <rect x="8" y="24" width="1584" height="372" rx="38" fill="#fff" filter="url(#es-wood)" opacity=".38" style="mix-blend-mode:multiply"/>
      <rect x="8" y="24" width="1584" height="372" rx="38" fill="url(#es-lacquer)"/><rect x="9" y="25" width="1582" height="370" rx="37" fill="none" stroke="#1a0e05" stroke-width="3"/>
      <rect x="626" y="62" width="348" height="318" rx="30" fill="#000" opacity=".55" filter="url(#es-soft)"/><rect x="630" y="60" width="340" height="314" rx="28" fill="#0b0907"/>
      ${pod('es', 470, 210, 164, { face: 'url(#es-face)', ringW: 6, cup: 20, grain: .1 })}
      <g id="era-seventies-mph">${dial(470, 210, 156, 135, 405, range(7, 20), { cls: 's-', minor: 4, numR: 46 })}</g>
      <g id="era-seventies-kmh" style="display:none">${dial(470, 210, 156, 135, 405, range(11, 20), { cls: 's-', minor: 2, numR: 46 })}</g>
      ${rim('es', 470, 210, 164)}
      ${pod('es', 1130, 210, 164, { face: 'url(#es-face)', ringW: 6, cup: 20, grain: .1 })}
      ${dial(1130, 210, 156, 135, 405, range(8), { cls: 's-', red: .75, numR: 46 })}${rim('es', 1130, 210, 164)}<text x="1130" y="292" class="s-cap">RPM × 1000</text>
      ${pod('es', 735, 140, 54, { face: 'url(#es-face)', ringW: 4, cup: 8, grain: .1 })}${dial(735, 140, 50, 225, 315, ['E', '', 'F'], { cls: 's-mini-', minor: 2, numR: 15, len: [5, 7, 10] })}${rim('es', 735, 140, 54)}<text x="735" y="168" class="s-mcap">FUEL</text>
      ${pod('es', 865, 140, 54, { face: 'url(#es-face)', ringW: 4, cup: 8, grain: .1 })}${dial(865, 140, 50, 225, 315, ['C', '', 'H'], { cls: 's-mini-', minor: 2, numR: 15, red: .76, len: [5, 7, 10] })}${rim('es', 865, 140, 54)}<text x="865" y="168" class="s-mcap">TEMP</text>
      <rect x="752" y="222" width="96" height="76" rx="6" fill="#000" stroke="#3a3a3a" stroke-width="2"/>
      <rect x="612" y="328" width="376" height="44" rx="8" fill="#050403" stroke="#2c1d10" stroke-width="2"/>`,
    live: () => `<defs><linearGradient id="es-needle" x1="0" x2="1"><stop offset="0" stop-color="#ffc07a"/><stop offset=".5" stop-color="#ff7b14"/><stop offset=".51" stop-color="#d45300"/><stop offset="1" stop-color="#f06b00"/></linearGradient></defs>
      <text x="470" y="320" class="s-cap" id="era-seventies-unit">MPH</text>
      ${needle('es', 'era-seventies-speed-needle', 470, 210, 150, { fill: 'url(#es-needle)', w: 9 })}${cap('es', 470, 210, 17)}${glare('es', 470, 210, 164, .8)}
      ${needle('es', 'era-seventies-rpm-needle', 1130, 210, 150, { fill: 'url(#es-needle)', w: 9 })}${cap('es', 1130, 210, 17)}${glare('es', 1130, 210, 164, .8)}
      ${needle('es', 'era-seventies-fuel-needle', 735, 140, 44, { fill: 'url(#es-needle)', w: 4.5, tail: .15 })}${cap('es', 735, 140, 7)}${glare('es', 735, 140, 54, .7)}
      ${needle('es', 'era-seventies-temp-needle', 865, 140, 44, { fill: 'url(#es-needle)', w: 4.5, tail: .15 })}${cap('es', 865, 140, 7)}${glare('es', 865, 140, 54, .7)}
      <text x="800" y="261" class="s-gear" id="era-seventies-gear" dominant-baseline="central">—</text>
      <g class="s-lamps"><text x="657" y="356" class="lamp-text" id="era-seventies-brake">BRAKE</text><text x="728" y="356" class="lamp-text" id="era-seventies-oil">OIL</text><text x="782" y="356" class="lamp-text blue" id="era-seventies-hi">HI</text><text x="856" y="356" class="lamp-text police" id="era-seventies-police">POLICE</text><text x="948" y="356" class="lamp-text" id="era-seventies-gen">GEN</text></g>
      <text x="800" y="44" class="s-moment" id="era-seventies-moment" dominant-baseline="central"></text>`,
  },
  digital: {
    back: () => `<defs>${materials('ed')}
      <linearGradient id="ed-housing" x2="0" y2="1"><stop offset="0" stop-color="#26282c"/><stop offset=".5" stop-color="#151619"/><stop offset="1" stop-color="#0b0c0e"/></linearGradient>
      <linearGradient id="ed-glass" x2="0" y2="1"><stop offset="0" stop-color="#071513"/><stop offset="1" stop-color="#020807"/></linearGradient></defs>
      <rect x="4" y="14" width="1592" height="392" rx="32" fill="url(#ed-housing)"/><rect x="4" y="14" width="1592" height="392" rx="32" fill="#fff" filter="url(#ed-grain)" opacity=".06"/>
      <rect x="4.5" y="14.5" width="1591" height="391" rx="32" fill="none" stroke="#3a3d42" stroke-width="1.5"/>
      <rect x="34" y="40" width="1532" height="340" rx="16" fill="#000"/><rect x="40" y="46" width="1520" height="328" rx="12" fill="url(#ed-glass)"/>
      <path d="M52 122H1548M52 304H1548" stroke="#0e2b28" stroke-width="2"/>
      <text x="84" y="94" class="d-silk">TACH</text>
      <g>${range(8).map(k => `<text x="${Math.min(1500, 180 + k * 6 * 28)}" y="112" class="d-scale">${k}</text>`).join('')}</g><text x="84" y="112" class="d-scale" text-anchor="start">×1000 RPM</text>
      <text x="110" y="146" class="d-silk">FUEL</text><text x="94" y="290" class="d-scale" text-anchor="start">E</text><text x="94" y="166" class="d-scale" text-anchor="start">F</text>
      <text x="260" y="146" class="d-silk">TEMP</text><text x="244" y="290" class="d-scale" text-anchor="start">C</text><text x="244" y="166" class="d-scale" text-anchor="start">H</text>
      <text x="1180" y="160" class="d-silk">GEAR</text>`,
    live: () => `<defs><pattern id="ed-mesh" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 0H4M0 0V4" stroke="#000" stroke-width=".8" opacity=".55"/></pattern>
      <linearGradient id="ed-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset=".35" stop-color="#fff" stop-opacity=".02"/><stop offset=".36" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
      <g id="era-digital-tach">${range(47).map(i => `<rect x="${170 + i * 28}" y="${66 - Math.round(i * .4)}" width="20" height="${28 + Math.round(i * .4)}" rx="1.5" data-i="${i}" class="bar${i >= 40 ? ' red' : i >= 32 ? ' amber' : ''}"/>`).join('')}</g>
      ${segDigit('era-digital-d0', 560, 142, 110, 148)}${segDigit('era-digital-d1', 690, 142, 110, 148)}${segDigit('era-digital-d2', 820, 142, 110, 148)}
      <text x="958" y="286" class="d-unit" id="era-digital-unit">MPH</text>
      ${segDigit('era-digital-gear', 1180, 176, 70, 100)}
      <g id="era-digital-fuel">${range(9).map(i => `<rect x="112" y="${270 - i * 12}" width="76" height="8" rx="1" data-i="${i}" class="bar small"/>`).join('')}</g>
      <g id="era-digital-temp">${range(9).map(i => `<rect x="262" y="${270 - i * 12}" width="76" height="8" rx="1" data-i="${i}" class="bar small${i >= 8 ? ' red' : ''}"/>`).join('')}</g>
      <text x="1400" y="200" class="d-label police" id="era-digital-police">POLICE</text><text x="1400" y="244" class="d-heat" id="era-digital-heat"></text>
      <text x="800" y="344" class="d-moment" id="era-digital-moment"></text>
      <rect x="40" y="46" width="1520" height="328" rx="12" fill="url(#ed-mesh)" opacity=".5"/><rect x="40" y="46" width="1520" height="328" rx="12" fill="url(#ed-sheen)"/>`,
  },
  nineties: {
    back: () => `<defs>${materials('en')}
      <linearGradient id="en-fascia" x2="0" y2="1"><stop offset="0" stop-color="#2a2c2f"/><stop offset="1" stop-color="#111214"/></linearGradient>
      <linearGradient id="en-hood" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".85"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
      <radialGradient id="en-face" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#151617"/><stop offset=".9" stop-color="#060606"/><stop offset="1" stop-color="#020202"/></radialGradient>
      <linearGradient id="en-lcd" x2="0" y2="1"><stop offset="0" stop-color="#1d1104"/><stop offset="1" stop-color="#0c0601"/></linearGradient></defs>
      <path d="M26 118Q26 34 116 34H1484Q1574 34 1574 118V342Q1574 394 1522 394H78Q26 394 26 342Z" fill="url(#en-fascia)"/>
      <path d="M26 118Q26 34 116 34H1484Q1574 34 1574 118V342Q1574 394 1522 394H78Q26 394 26 342Z" fill="#fff" filter="url(#en-grain)" opacity=".05"/>
      ${pod('en', 420, 222, 160, { face: 'url(#en-face)', ringW: 4, cup: 18, grain: .08 })}
      <g filter="url(#en-glow)">${dial(420, 222, 150, 140, 400, range(8), { cls: 'n-', red: .78, numR: 42 })}</g>${rim('en', 420, 222, 160)}
      <text x="420" y="176" class="n-cap">×1000 r/min</text>
      <path d="${arc(420, 222, 104, 60, 120)}" class="n-track"/><text x="420" y="350" class="n-small">C   TEMP   H</text>
      ${pod('en', 1180, 222, 160, { face: 'url(#en-face)', ringW: 4, cup: 18, grain: .08 })}
      <g filter="url(#en-glow)"><g id="era-nineties-mph">${dial(1180, 222, 150, 140, 400, range(8, 20), { cls: 'n-', minor: 4, numR: 42 })}</g><g id="era-nineties-kmh" style="display:none">${dial(1180, 222, 150, 140, 400, range(13, 20), { cls: 'n-', minor: 2, numR: 42 })}</g></g>
      ${rim('en', 1180, 222, 160)}<path d="${arc(1180, 222, 104, 60, 120)}" class="n-track"/><text x="1180" y="350" class="n-small">E   FUEL   F</text>
      <rect x="636" y="146" width="328" height="158" rx="12" fill="#09090a" stroke="#2b2c2f" stroke-width="3"/><rect x="652" y="160" width="296" height="130" rx="6" fill="url(#en-lcd)"/>
      <text x="800" y="226" class="n-lcd big ghost" dominant-baseline="central">8</text>
      <rect x="26" y="34" width="1548" height="96" fill="url(#en-hood)" rx="80"/>`,
    live: () => `<defs><linearGradient id="en-needle" x1="0" x2="1"><stop offset="0" stop-color="#ff9a80"/><stop offset=".5" stop-color="#ff2a12"/><stop offset=".51" stop-color="#c81200"/><stop offset="1" stop-color="#ff3a1e"/></linearGradient></defs>
      <path id="era-nineties-temp" d="M0 0" class="n-mini"/><path id="era-nineties-fuel" d="M0 0" class="n-mini"/>
      <text x="1180" y="176" class="n-cap" id="era-nineties-unit">MPH</text>
      <g filter="url(#en-glow)">${needle('en', 'era-nineties-rpm-needle', 420, 222, 146, { fill: 'url(#en-needle)', w: 7, tail: .12 })}${needle('en', 'era-nineties-speed-needle', 1180, 222, 146, { fill: 'url(#en-needle)', w: 7, tail: .12 })}</g>
      <circle cx="420" cy="222" r="24" fill="#121314" stroke="#3a3c40" stroke-width="2"/><circle cx="1180" cy="222" r="24" fill="#121314" stroke="#3a3c40" stroke-width="2"/>
      ${glare('en', 420, 222, 160, .55)}${glare('en', 1180, 222, 160, .55)}
      <text x="800" y="226" class="n-lcd big" id="era-nineties-gear" dominant-baseline="central">—</text><text x="800" y="276" class="n-lcd" id="era-nineties-moment"></text>
      <text x="800" y="128" class="n-small police" id="era-nineties-police">POLICE</text>`,
  },
  modern: {
    back: () => `<defs>${materials('em')}
      <radialGradient id="em-glow" cx=".5" cy="1" r=".75"><stop offset="0" stop-color="#3b5bff" stop-opacity=".3"/><stop offset="1" stop-color="#3b5bff" stop-opacity="0"/></radialGradient></defs>
      <path d="${arc(800, 470, 420, 205, 335)}" class="m-track"/>
      ${range(32).map(i => { const deg = 205 + i * 130 / 32, major = i % 4 === 0, [x1, y1] = pt(800, 470, major ? 446 : 440, deg), [x2, y2] = pt(800, 470, 432, deg); return `<path d="M${x1} ${y1}L${x2} ${y2}" class="m-tick${major ? ' major' : ''}${i >= 26 ? ' hot' : ''}"/>`; }).join('')}
      ${range(8).map(k => { const [x, y] = pt(800, 470, 396, 205 + k * 130 / 8); return `<text x="${x}" y="${y}" class="m-scale${k >= 7 ? ' hot' : ''}" dominant-baseline="central">${k}</text>`; }).join('')}
      <rect x="80" y="160" width="290" height="170" rx="18" class="m-card"/><rect x="1230" y="160" width="290" height="170" rx="18" class="m-card"/>
      <text x="110" y="196" class="m-label">FUEL</text><rect x="110" y="210" width="230" height="6" rx="3" class="m-bar"/>
      <text x="1260" y="196" class="m-label">ENGINE</text><rect x="1260" y="210" width="230" height="6" rx="3" class="m-bar"/>
      <text x="110" y="312" class="m-label">RPM</text>`,
    live: () => `<defs><linearGradient id="em-arc" x2="1"><stop offset="0" stop-color="#38d6ff"/><stop offset=".62" stop-color="#7a6cff"/><stop offset="1" stop-color="#ff4f9a"/></linearGradient>
      <linearGradient id="em-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
      <path id="era-modern-rpm" d="${arc(800, 470, 420, 205, 335)}" class="m-fill" pathLength="100"/>
      <text x="800" y="246" class="m-speed" id="era-modern-speed">—</text><text x="800" y="290" class="m-unit" id="era-modern-unit">MPH</text>
      <text x="800" y="340" class="m-gear" id="era-modern-gear">—</text>
      <rect id="era-modern-fuel" x="110" y="210" width="0" height="6" rx="3" class="m-barfill"/><rect id="era-modern-temp" x="1260" y="210" width="0" height="6" rx="3" class="m-barfill"/>
      <text x="110" y="286" class="m-rpm" id="era-modern-rpm-text">—</text>
      <text x="1490" y="300" class="m-label police" id="era-modern-police" text-anchor="end">POLICE</text>
      <text x="800" y="388" class="m-moment" id="era-modern-moment"></text>`,
  },
};

export function eraMarkup() {
  return `<section id="era-deck" class="era-deck" data-era="modern" data-cinematic="" data-moment="" data-police="" hidden>
    <header class="era-header"><span class="era-brand">ERA</span><span id="era-detected">—</span><span id="era-status">WAITING FOR BEAMNG</span></header>
    <div class="era-stage">${ERAS.map(([id]) => `<div class="era-face" data-face="${id}" ${id === 'modern' ? '' : 'hidden'}><svg viewBox="0 0 1600 420" class="era-svg era-back" aria-hidden="true">${faces[id].back()}</svg><svg viewBox="0 0 1600 420" class="era-svg era-live" aria-hidden="true">${faces[id].live()}</svg></div>`).join('')}<div class="era-letterbox" aria-hidden="true"><i></i><i></i></div></div>
    <footer class="era-footer"><label class="era-picker"><span>Era</span><select id="era-mode" aria-label="Cockpit era"><option value="auto">Auto</option>${ERAS.map(([id, name, years]) => `<option value="${id}">${name} · ${years}</option>`).join('')}</select></label><div id="era-media-slot"></div><span class="era-car" id="era-car">—</span></footer>
  </section>`;
}

export class EraView {
  constructor(ids, actions) {
    this.ids = ids; this.root = ids['era-deck']; this.era = null; this.km = null;
    ids['era-mode'].onchange = e => actions.eraMode?.(e.target.value);
  }
  put(id, v) { const e = this.ids[id]; if (e && e.textContent !== String(v)) e.textContent = v; }
  rot(id, deg, cx, cy) { this.ids[id]?.setAttribute('transform', `rotate(${deg.toFixed(2)} ${cx} ${cy})`); }
  width(id, ratio, full) { this.ids[id]?.setAttribute('width', (clamp(ratio, 0, 1) * full).toFixed(1)); }
  bars(id, ratio) { const g = this.ids[id]; if (!g) return; const n = g.children.length, lit = Math.round(clamp(ratio, 0, 1) * n); for (const b of g.children) b.classList.toggle('on', Number(b.dataset.i) < lit); }
  units(prefix, km) { const m = this.ids[`era-${prefix}-mph`], k = this.ids[`era-${prefix}-kmh`]; if (m) m.style.display = km ? 'none' : ''; if (k) k.style.display = km ? '' : 'none'; }
  // Small arc gauges (Nineties), across the bottom of a dial: from 120° (left) towards 60° (right).
  mini(id, cx, cy, ratio) {
    const e = this.ids[id]; if (!e) return; const r = clamp(ratio, 0, 1);
    const [x1, y1] = pt(cx, cy, 104, 120), [x2, y2] = pt(cx, cy, 104, 120 - 60 * r);
    e.setAttribute('d', r > .01 ? `M${x1} ${y1}A104 104 0 0 0 ${x2} ${y2}` : 'M0 0');
  }
  update({ settings, data, rpm, speed, moments, now }) {
    const years = data.connected ? data.moments?.years ?? this.lastYears : null;
    if (data.moments?.years) this.lastYears = data.moments.years;
    const { era, auto, detected } = resolveEra(settings.eraMode, years);
    const km = settings.units === 'kmh';
    if (era !== this.era) {
      this.era = era; this.root.dataset.era = era; this.km = null;
      this.root.querySelectorAll('.era-face').forEach(f => { f.hidden = f.dataset.face !== era; });
    }
    if (km !== this.km) { this.km = km; for (const id of ['chrome', 'seventies', 'nineties']) this.units(id, km); }
    if (this.ids['era-mode'].value !== (settings.eraMode || 'auto')) this.ids['era-mode'].value = settings.eraMode || 'auto';
    const info = ERAS.find(([id]) => id === era);
    this.ids['era-mode'].options[0].textContent = auto && detected ? `Auto · ${info[1]}` : 'Auto';
    this.put('era-detected', `${info[1].toUpperCase()} · ${info[2]}${auto ? detected ? ' · MATCHED TO YOUR CAR' : ' · CAR YEAR UNKNOWN' : ''}`);
    this.put('era-status', settings.demo ? 'DEMO · SIMULATED DATA' : data.connected ? 'LIVE VEHICLE DATA' : 'WAITING FOR BEAMNG');
    this.put('era-car', data.connected ? [data.vehicleName || 'BeamNG.drive', yearsLabel(years)].filter(Boolean).join(' · ') : '—');

    const live = !!data.connected;
    const rpmR = live ? clamp(rpm / 8000, 0, 1) : 0, fuel = live && Number.isFinite(data.fuel) ? data.fuel : 0;
    const temp = live && Number.isFinite(data.engineTemp) ? clamp((data.engineTemp - 40) / 90, 0, 1) : 0;
    const selector = String(data.selectedGear || '').trim();
    const gear = !live ? '—' : selector || gearLabel(data.gear);
    const mph = Math.round(speed);
    const msg = moments ? momentMessage(moments) : null, p = moments?.pursuit;
    this.root.dataset.moment = msg?.kind || '';
    this.root.dataset.police = p?.active ? (p.near < 60 ? 'near' : 'chase') : '';
    this.root.dataset.cinematic = moments?.cinematic || '';
    const momentText = msg ? `${msg.title}  ${msg.detail}` : '';
    const f = `era-${era}-`;
    this.put(f + 'moment', momentText);
    this.ids[f + 'police']?.classList.toggle('on', !!p?.active);
    switch (era) {
      case 'chrome': {
        const max = km ? 220 : 140;
        this.width('era-chrome-ribbon', live ? speed / max : 0, RIBBON_W);
        this.put('era-chrome-unit', km ? 'KILOMETRES PER HOUR' : 'MILES PER HOUR');
        this.rot('era-chrome-rpm-needle', -135 + rpmR * 270, 210, 210);
        // Needles are drawn pointing up (270°). Fuel sweeps the top, E (205°) to F (335°);
        // temperature the bottom, C (155°) to H (25°).
        this.rot('era-chrome-fuel-needle', -65 + fuel * 130, 1390, 210);
        this.rot('era-chrome-temp-needle', -115 - temp * 130, 1390, 210);
        const g = !live ? '' : data.gear === -1 ? 'R' : selector === 'P' ? 'P' : data.gear === 0 ? 'N' : data.gear >= 3 || selector === 'D' ? 'D' : 'L';
        const gi = ['P', 'R', 'N', 'D', 'L'].indexOf(g);
        this.ids['era-chrome-prndl'].querySelectorAll('text').forEach(t => t.classList.toggle('on', t.dataset.gear === g));
        this.ids['era-chrome-pointer'].setAttribute('transform', `translate(${gi < 0 ? -100 : PRNDL_X(gi)} 0)`);
        this.ids['era-chrome-hi'].classList.toggle('on', live && !!data.lights?.highBeam);
        break;
      }
      case 'seventies': {
        const max = km ? 220 : 140;
        this.put('era-seventies-unit', km ? 'KM/H' : 'MPH');
        this.rot('era-seventies-speed-needle', -135 + (live ? clamp(speed / max, 0, 1) : 0) * 270, 470, 210);
        this.rot('era-seventies-rpm-needle', -135 + rpmR * 270, 1130, 210);
        this.rot('era-seventies-fuel-needle', -45 + fuel * 90, 735, 140); this.rot('era-seventies-temp-needle', -45 + temp * 90, 865, 140);
        this.put('era-seventies-gear', gear);
        this.ids['era-seventies-brake'].classList.toggle('on', live && !!data.lights?.handbrake);
        this.ids['era-seventies-oil'].classList.toggle('on', live && !!data.lights?.oil);
        this.ids['era-seventies-hi'].classList.toggle('on', live && !!data.lights?.highBeam);
        this.ids['era-seventies-gen'].classList.toggle('on', live && !!data.lights?.battery);
        break;
      }
      case 'digital': {
        const text = live ? String(Math.min(999, mph)).padStart(3, ' ') : '  -';
        ['d0', 'd1', 'd2'].forEach((d, i) => setDigit(this.ids[`era-digital-${d}`], text[i]));
        const gc = !live ? '-' : gear === 'R' || gear === 'P' || gear === 'N' || gear === 'D' ? gear : /^\d/.test(gear) ? gear[0] : gear[0]?.toUpperCase() || '-';
        setDigit(this.ids['era-digital-gear'], SEGMENTS[gc] !== undefined ? gc : '-');
        this.put('era-digital-unit', km ? 'KM/H' : 'MPH');
        this.bars('era-digital-tach', rpmR); this.bars('era-digital-fuel', fuel); this.bars('era-digital-temp', temp);
        this.put('era-digital-heat', p?.active ? '■'.repeat(Math.max(1, p.level)) : '');
        break;
      }
      case 'nineties': {
        const max = km ? 260 : 160;
        this.put('era-nineties-unit', km ? 'KM/H' : 'MPH');
        this.rot('era-nineties-speed-needle', -130 + (live ? clamp(speed / max, 0, 1) : 0) * 260, 1180, 222);
        this.rot('era-nineties-rpm-needle', -130 + rpmR * 260, 420, 222);
        this.mini('era-nineties-fuel', 1180, 222, fuel); this.mini('era-nineties-temp', 420, 222, temp);
        this.put('era-nineties-gear', gear);
        break;
      }
      default: {
        this.put('era-modern-speed', live ? mph : '—'); this.put('era-modern-unit', km ? 'KM/H' : 'MPH');
        this.put('era-modern-gear', gear); this.put('era-modern-rpm-text', live ? (rpm / 1000).toFixed(1) : '—');
        this.ids['era-modern-rpm'].style.strokeDasharray = `${(rpmR * 100).toFixed(1)} 100`;
        this.width('era-modern-fuel', fuel, 230); this.width('era-modern-temp', temp, 230);
      }
    }
  }
}
