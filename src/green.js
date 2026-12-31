// The lie of a green from aerial surveys, and what a straight line across it meets.
// Greens are filed under slopes/ by where they are, and only those near the player are fetched.
import { distance, toLocal, offset } from './geo.js';
import { inside } from './course.js';

const CELL = 0.05, OFF = -128; // degrees; a grid square that isn't on the green
const key = (p) => `${Math.floor(p.lat / CELL + 1e-9)}_${Math.floor(p.lng / CELL + 1e-9)}`;

// One stored green: a = centre, r = outline in tenths of a metre east and north of it, x y = first
// grid point, c = columns, d = spacing in metres, s = rise east then north per point in 0.2% steps,
// t = survey year if known, w = 1 when an older survey shows a different shape.
export function unpack({ a, r, x, y, c, d, s, t, w }) {
  const at = { lat: a[0], lng: a[1] }, raw = atob(s), n = raw.length / 2;
  const read = (i) => { const v = (raw.charCodeAt(i) << 24) >> 24; return v === OFF ? null : v / 500; };
  const line = [];
  for (let i = 0; i < r.length; i += 2) line.push(offset(at, 0, r[i] / 10, r[i + 1] / 10));
  return { at, line, x0: x, y0: y, cols: c, step: d, year: t, changed: Boolean(w), e: Array.from({ length: n }, (_, i) => read(i)), n: Array.from({ length: n }, (_, i) => read(n + i)) };
}

const files = new Map(); // key: greens there; empty where none are surveyed
const get = async (k) => {
  const r = await fetch(new URL(`../slopes/${Math.floor(k.split('_')[0] * CELL + 1e-9)}/${k}.json`, import.meta.url));
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`slopes ${r.status}`);
  return r.json();
};
// Fetches the greens around these places. True if any were new.
export async function loadSlopes(places) {
  const want = new Set(places.flatMap((p) => [[-20, -20], [-20, 20], [20, -20], [20, 20]].map(([x, y]) => key(offset(p, 0, x, y)))));
  const got = await Promise.all([...want].filter((k) => !files.has(k)).map(async (k) => {
    files.set(k, []); // not asked for twice
    try { const l = await get(k); files.set(k, l.map(unpack)); return l.length > 0; } catch { files.delete(k); return false; }
  }));
  return got.some(Boolean);
}
// The surveyed green that `p` is on, or just beside.
export function slopesFor(p, list = [...files.values()].flat()) {
  const near = list.filter((g) => distance(g.at, p) < 120);
  return near.find((g) => inside(p, g.line)) || near.filter((g) => distance(g.at, p) < 15).sort((a, b) => distance(a.at, p) - distance(b.at, p))[0] || null;
}

// Rise to the east and north as fractions, blended between the nearest grid points. Null off the green.
export function slopeAt(g, p) {
  const q = toLocal(g.at, 0, p), x = (q.x - g.x0) / g.step, y = (q.y - g.y0) / g.step, i = Math.floor(x), j = Math.floor(y);
  let w = 0, e = 0, n = 0;
  for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) {
    const k = b * g.cols + a;
    if (a < 0 || b < 0 || a >= g.cols || g.e[k] == null) continue;
    const s = Math.max(1e-6, (1 - Math.abs(x - a)) * (1 - Math.abs(y - b)));
    w += s; e += s * g.e[k]; n += s * g.n[k];
  }
  return w ? { e: e / w, n: n / w } : null;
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
