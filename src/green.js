// The lie of a green from the aerial survey, and what a straight line across it meets.
import { distance, toLocal } from './geo.js';

export const slopesFor = (list, pin) => list.find((g) => distance(g.at, pin) < 15) || null;

// Rise to the east and north as fractions, blended between the nearest cells. Null off the green.
export function slopeAt(g, p) {
  const q = toLocal(g.at, 0, p), x = q.x - g.x0, y = q.y - g.y0, i = Math.floor(x), j = Math.floor(y);
  let w = 0, e = 0, n = 0;
  for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) {
    const k = b * g.cols + a;
    if (a < 0 || b < 0 || a >= g.cols || g.e[k] == null) continue;
    const s = Math.max(1e-6, (1 - Math.abs(x - a)) * (1 - Math.abs(y - b)));
    w += s; e += s * g.e[k]; n += s * g.n[k];
  }
  return w ? { e: e / w / 1000, n: n / w / 1000 } : null;
}

// Along the line from ball to hole: length in metres, average climb, and average rise to the right
// (above zero, the ball breaks left). Null if the line leaves the mapped green.
export function putt(g, ball, hole) {
  const d = toLocal(ball, 0, hole), length = Math.hypot(d.x, d.y);
  if (length < 0.3) return null;
  const ux = d.x / length, uy = d.y / length, steps = Math.max(4, Math.ceil(length * 2));
  let up = 0, right = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, s = slopeAt(g, { lat: ball.lat + (hole.lat - ball.lat) * t, lng: ball.lng + (hole.lng - ball.lng) * t });
    if (!s) return null;
    up += (s.e * ux + s.n * uy) / (steps + 1); right += (s.e * uy - s.n * ux) / (steps + 1);
  }
  return { length, up, right };
}
