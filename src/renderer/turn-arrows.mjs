// Floating chevrons over the road at the next navigation turn.
// Works for any camera set through withTrafficCamera.
import { projectTraffic } from './traffic-3d.mjs';
import { viewPoint, mapPose } from './static-scene.mjs';

const STEP = 2, WINDOW = 5; // resample every 2 m; compare headings 10 m either side

// Route points ahead of the car in car-relative metres (x right, y forward), every STEP metres.
export function routeAhead(map, lookahead = 170) {
  const pose = mapPose(map), route = map?.route;
  if (!pose || !Array.isArray(route) || route.length < 2) return [];
  const points = route.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(p => viewPoint(p, pose));
  if (points.length < 2) return [];
  let start = 0, best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(ax + dx * t, ay + dy * t);
    if (d < best) { best = d; start = i + t; }
  }
  if (best > 40) return [];
  const out = [];
  let i = Math.floor(start), t = start - i, travelled = 0;
  let [x, y] = [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t];
  out.push([x, y]);
  let carry = 0;
  for (; i < points.length - 1 && travelled < lookahead; i++) {
    const [bx, by] = points[i + 1]; let length = Math.hypot(bx - x, by - y);
    while (length > 0 && carry + length >= STEP && travelled < lookahead) {
      const f = (STEP - carry) / length; x += (bx - x) * f; y += (by - y) * f; length = Math.hypot(bx - x, by - y);
      out.push([x, y]); carry = 0; travelled += STEP;
    }
    carry += length; x = bx; y = by;
  }
  return out;
}

const heading = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]); // clockwise from forward

// The first sharp bend in the route ahead: where it is, which way it goes, and the exit direction.
export function nextTurn(path, { minAngle = 35, minDistance = 4 } = {}) {
  for (let k = WINDOW; k < path.length - WINDOW; k++) {
    const distance = k * STEP;
    if (distance < minDistance) continue;
    const turn = angleAt(path, k);
    if (Math.abs(turn) * 180 / Math.PI < minAngle) continue;
    // Settle on the sharpest point of this bend.
    let peak = k;
    for (let j = k + 1; j < Math.min(path.length - WINDOW, k + 8); j++) if (Math.abs(angleAt(path, j)) > Math.abs(angleAt(path, peak))) peak = j;
    const angle = angleAt(path, peak), [x, y] = path[peak], out = path[peak + WINDOW], length = Math.hypot(out[0] - x, out[1] - y) || 1;
    return { x, y, distance: peak * STEP, angle: angle * 180 / Math.PI, direction: angle > 0 ? 'right' : 'left', exit: [(out[0] - x) / length, (out[1] - y) / length] };
  }
  return null;
}
function angleAt(path, k) { const turn = heading(path[k], path[k + WINDOW]) - heading(path[k - WINDOW], path[k]); return Math.atan2(Math.sin(turn), Math.cos(turn)); }

// Chevrons (››››) floating above the exit of the next turn, sweeping toward the turn.
export function drawTurnArrows(ctx, turn, w, h, now) {
  if (!turn) return;
  const fade = Math.max(0, Math.min(1, (170 - turn.distance) / 50)) * Math.max(0, Math.min(1, (turn.distance - 2) / 5));
  if (!fade) return;
  const anchor = [turn.x + turn.exit[0] * 7, turn.y + turn.exit[1] * 7, 2.6], p = projectTraffic(anchor, w, h);
  if (!p) return;
  const edge = projectTraffic([anchor[0] + 1, anchor[1], anchor[2]], w, h);
  // Readable from far away: never smaller than ~3% of the view height.
  const metre = Math.max(h * .028, Math.min(h * .08, edge ? Math.abs(edge.x - p.x) : 0));
  const dir = turn.direction === 'right' ? 1 : -1, count = 4, height = 2.2 * metre, depth = .8 * metre, thick = .42 * metre, gap = .85 * metre;
  ctx.save(); ctx.globalAlpha = fade; ctx.lineJoin = 'round';
  for (let i = 0; i < count; i++) {
    const cx = p.x + dir * (i - (count - 1) / 2) * gap;
    // A pulse sweeps through the chevrons in the direction of travel.
    const pulse = .55 + .45 * Math.max(0, Math.cos(((now / 700) - i * .22) % 1 * Math.PI * 2));
    const shape = [[-depth, -height / 2], [-depth + thick, -height / 2], [thick, 0], [-depth + thick, height / 2], [-depth, height / 2], [0, 0]];
    ctx.beginPath(); shape.forEach(([x, y], n) => n ? ctx.lineTo(cx + x * dir, p.y + y) : ctx.moveTo(cx + x * dir, p.y + y)); ctx.closePath();
    ctx.shadowColor = '#3f9bff'; ctx.shadowBlur = metre * .9 * pulse;
    ctx.fillStyle = `rgba(226,240,255,${.55 + .4 * pulse})`; ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = `rgba(64,150,255,${.7 + .3 * pulse})`; ctx.lineWidth = Math.max(1.5, metre * .09); ctx.stroke();
  }
  ctx.restore();
}

// Chevrons for the next turn on the active route, if any.
export function drawRouteGuidance(ctx, map, w, h, now) {
  const path = routeAhead(map);
  if (path.length < 2) return null;
  const turn = nextTurn(path);
  drawTurnArrows(ctx, turn, w, h, now);
  return turn;
}