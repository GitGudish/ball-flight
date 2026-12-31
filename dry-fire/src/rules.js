// Scoring, bullet paths, the drill timer and the aim trace. Pure logic. The shooter starts at the origin facing -Z.
import { CONFIG } from './config.js';

/** How much of an octagon's corners are cut: x and y, as shares of its half size, add up to at most this. */
export const CUT = 1.45;
export const shapeOf = (t) => (t.shape === 'octagon' ? CONFIG.octagon : CONFIG.paper);
const radius = (t) => t.r ?? CONFIG.plate.radius;
/** Points for a hit at (x, y) from the target's centre. Touching a line earns the better score. 0 is off the target. */
export function scoreAt(target, x, y) {
  const { bulletRadius: r, plate, miss } = CONFIG.score;
  if (target.popper) return Math.hypot(x, y) <= radius(target) + r || (Math.abs(x) <= CONFIG.popper.neck / 2 + r && y < 0 && y >= -CONFIG.popper.foot) ? plate : 0;
  if (target.kind === 'plate') return Math.hypot(x, y) <= radius(target) + r ? plate : 0;
  const board = shapeOf(target), eight = board === CONFIG.octagon; // an octagon is a rectangle with its corners cut
  const points = board.zones.find((z) => { const u = Math.abs(x) / (z.w / 2 + r), v = Math.abs(y - z.y) / (z.h / 2 + r); return u <= 1 && v <= 1 && (!eight || u + v <= CUT); })?.points ?? 0;
  return points && target.kind === 'noshoot' ? miss : points;
}

/** Where a target is right now: { x, y, a }, with a its tilt. Drawing and scoring both use this, so they always agree. */
export function place(t, now, out = {}) {
  out.x = t.x; out.y = t.y; out.a = 0;
  if (!t.motion) return out;
  const { type, period, reach, arm, angle } = t.motion, wave = Math.sin((now / period) * Math.PI * 2);
  if (type === 'slide') out.x += reach * wave;
  else { const a = angle * wave; out.x += arm * Math.sin(a); out.y += arm * (Math.cos(a) - 1); out.a = -a; }
  return out;
}

/** The solid pieces of a wall around its ports: [{ x, y, w, h }] by centre, measured from the wall's middle. Used for both drawing and stopping bullets. */
export function solids({ w, h, ports = [] }) {
  const out = [], add = (l, r, b, t) => { if (r - l > 1e-6 && t - b > 1e-6) out.push({ x: (l + r) / 2, y: (b + t) / 2, w: r - l, h: t - b }); };
  let left = -w / 2;
  for (const p of [...ports].sort((a, b) => a.x - b.x)) {
    const l = p.x - p.w / 2, r = p.x + p.w / 2;
    add(left, l, 0, h); add(l, r, 0, p.y - p.h / 2); add(l, r, p.y + p.h / 2, h); left = r;
  }
  add(left, w / 2, 0, h);
  return out;
}

/** Follows a bullet to the first thing it meets: { surface, x, y, z, hit }. hit is set for targets only. */
export function resolveShot({ origin: o, dir: d }, { targets, walls = [], backstop, down, now = 0 }) {
  let best = Infinity, surface = 'sky', hit = null;
  const at = {}, reach = (z) => (z - o.z) / d.z;
  const nearer = (t) => t > 0 && t < best;
  if (d.y < 0 && nearer(-o.y / d.y)) { best = -o.y / d.y; surface = 'ground'; }
  if (d.z < 0 && nearer(reach(-backstop))) { best = reach(-backstop); surface = 'ground'; }
  for (const w of walls) {
    const a = ((w.turn ?? 0) * Math.PI) / 180, nx = Math.sin(a), nz = Math.cos(a), t = ((w.x - o.x) * nx + (w.z - o.z) * nz) / (d.x * nx + d.z * nz);
    const x = (o.x + d.x * t - w.x) * nz - (o.z + d.z * t - w.z) * nx, y = o.y + d.y * t;
    if (nearer(t) && solids(w).some((s) => Math.abs(x - s.x) <= s.w / 2 && Math.abs(y - s.y) <= s.h / 2)) { best = t; surface = 'wall'; }
  }
  targets.forEach((target, i) => {
    const t = reach(target.z); if (!nearer(t) || down?.has(i) || d.z >= 0) return;
    place(target, now, at);
    const dx = o.x + d.x * t - at.x, dy = o.y + d.y * t - at.y, c = Math.cos(at.a), s = Math.sin(at.a), x = dx * c + dy * s, y = dy * c - dx * s, points = scoreAt(target, x, y);
    if (points) { best = t; surface = target.kind; hit = { target: i, x, y, points }; }
  });
  if (best === Infinity) best = backstop;
  return { surface, hit, dist: best, x: o.x + d.x * best, y: o.y + d.y * best, z: o.z + d.z * best };
}

/** One timed attempt: ready (gun up) -> standby (random wait) -> live (after the beep) -> done, or false for a false start. */
export class Run {
  constructor(drill, random = Math.random) { Object.assign(this, { drill, random, state: 'ready', shots: [], down: new Set(), faults: 0 }); }
  get over() { return this.state === 'done' || this.state === 'false'; }
  /** Call every frame. Returns the new state when it changes, otherwise null. */
  update(now, lowered) {
    const { settle, delayMin, delayRandom, limit, stageLimit } = CONFIG.run, from = this.state;
    if (from === 'ready') {
      if (!lowered) this.since = null;
      else if (now - (this.since ??= now) >= settle) { this.state = 'standby'; this.beepAt = now + delayMin + this.random() * delayRandom; }
    } else if (from === 'standby') {
      if (!lowered) this.state = 'false';
      else if (now >= this.beepAt) { this.state = 'live'; this.start = now; }
    } else if (from === 'live' && now - this.start > (this.drill.stage ? stageLimit : limit)) this.state = 'done';
    return this.state === from ? null : this.state;
  }
  #need(t) { return t.kind === 'noshoot' ? 0 : t.kind === 'plate' ? 1 : this.drill.each ?? 1; }
  #hits(i) { return this.shots.filter((s) => s.hit?.target === i).map((s) => s.hit.points).sort((a, b) => b - a); }
  /** Targets that still need hits. */
  get left() { return this.drill.targets.filter((t, i) => this.#hits(i).length < this.#need(t)).length; }
  shot(now, hit, fault = false) {
    if (this.state === 'standby') this.state = 'false';
    if (this.state !== 'live') return;
    this.shots.push({ t: (now - this.start) / 1000, hit, fault }); if (fault) this.faults++;
    const { targets, each, free } = this.drill;
    if (hit && targets[hit.target].kind === 'plate') this.down.add(hit.target);
    if (free ? this.left === 0 : this.shots.length >= each * targets.length) this.state = 'done';
  }
  result() {
    let points = this.faults * CONFIG.score.miss, misses = 0, penalties = this.faults;
    this.drill.targets.forEach((t, i) => {
      const hits = this.#hits(i), need = this.#need(t);
      if (t.kind === 'noshoot') { penalties += hits.length; points += hits.length * CONFIG.score.miss; return; }
      const best = hits.slice(0, need); misses += need - best.length;
      points += best.reduce((a, b) => a + b, 0) + (need - best.length) * CONFIG.score.miss;
    });
    const times = this.shots.map((s) => s.t), time = times.at(-1) ?? 0;
    return { points, misses, penalties, time, first: times[0] ?? 0, splits: times.slice(1).map((t, i) => t - times[i]), factor: time ? Math.max(0, points) / time : 0 };
  }
}

/** Remembers where the gun has been pointing, as angles, so walking doesn't show up as a bad trigger pull. */
export class Trace {
  #size = 256; #data = new Float64Array(this.#size * 3); #n = 0;
  add(t, dir) { const k = (this.#n++ % this.#size) * 3; this.#data[k] = t; this.#data[k + 1] = Math.atan2(dir.x, -dir.z); this.#data[k + 2] = Math.asin(Math.max(-1, Math.min(1, dir.y))); }
  clear() { this.#n = 0; }
  around(t, before = CONFIG.trace.before, after = CONFIG.trace.after) {
    const out = [];
    for (let i = Math.max(0, this.#n - this.#size); i < this.#n; i++) {
      const k = (i % this.#size) * 3, dt = this.#data[k] - t;
      if (dt >= -before && dt <= after) out.push({ t: dt, x: this.#data[k + 1], y: this.#data[k + 2] });
    }
    return out;
  }
}

/** How far (in radians), and which way, the aim moved during the last part of the trigger pull. */
export function pullMovement(path) {
  const pre = path.filter((p) => p.t <= 0);
  if (pre.length < 2) return null;
  const end = pre.at(-1), from = pre.findLast((p) => p.t <= -CONFIG.trace.pull) ?? pre[0];
  const x = end.x - from.x, y = end.y - from.y, size = Math.hypot(x, y), side = size * 0.38;
  return { x, y, size, direction: [Math.abs(y) > side && (y > 0 ? 'up' : 'down'), Math.abs(x) > side && (x > 0 ? 'right' : 'left')].filter(Boolean).join(' and ') };
}
