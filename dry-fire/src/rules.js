// Scoring, the drill timer and the aim trace. Pure logic. The shooter stands at the origin facing -Z.
import { CONFIG } from './config.js';

/** Points for a hit at (x, y) from the target's centre. Touching a line earns the better score. 0 is off the target. */
export function scoreAt(kind, x, y) {
  const { bulletRadius: r, plate } = CONFIG.score;
  if (kind === 'plate') return Math.hypot(x, y) <= CONFIG.plate.radius + r ? plate : 0;
  return CONFIG.paper.zones.find((z) => Math.abs(x) <= z.w / 2 + r && Math.abs(y - z.y) <= z.h / 2 + r)?.points ?? 0;
}

/** Where a line from o along d crosses the target line `dist` metres downrange, or null if it never does. */
export function crossing(o, d, dist, out = {}) {
  const t = (-dist - o.z) / d.z;
  if (d.z >= -1e-6 || !(t > 0)) return null;
  out.x = o.x + d.x * t; out.y = o.y + d.y * t;
  return out;
}

/** What a shot crossing the target line at p hits: { target, x, y, points }, or null for a miss. */
export function hitTest(p, targets, down) {
  for (let i = 0; p && i < targets.length; i++) {
    const x = p.x - targets[i].x, y = p.y - targets[i].y, points = down?.has(i) ? 0 : scoreAt(targets[i].kind, x, y);
    if (points) return { target: i, x, y, points };
  }
  return null;
}

/** One timed attempt: ready (gun up) -> standby (random wait) -> live (after the beep) -> done, or false for a false start. */
export class Run {
  constructor(drill, random = Math.random) { Object.assign(this, { drill, random, state: 'ready', shots: [], down: new Set() }); }
  get over() { return this.state === 'done' || this.state === 'false'; }
  /** Call every frame. Returns the new state when it changes, otherwise null. */
  update(now, lowered) {
    const { settle, delayMin, delayRandom, limit } = CONFIG.run, from = this.state;
    if (from === 'ready') {
      if (!lowered) this.since = null;
      else if (now - (this.since ??= now) >= settle) { this.state = 'standby'; this.beepAt = now + delayMin + this.random() * delayRandom; }
    } else if (from === 'standby') {
      if (!lowered) this.state = 'false';
      else if (now >= this.beepAt) { this.state = 'live'; this.start = now; }
    } else if (from === 'live' && now - this.start > limit) this.state = 'done';
    return this.state === from ? null : this.state;
  }
  shot(now, hit) {
    if (this.state === 'standby') this.state = 'false';
    if (this.state !== 'live') return;
    this.shots.push({ t: (now - this.start) / 1000, hit });
    const { targets, each } = this.drill;
    if (hit && !each) this.down.add(hit.target);
    if (each ? this.shots.length >= each * targets.length : this.down.size === targets.length) this.state = 'done';
  }
  result() {
    const { targets, each: need = 1 } = this.drill;
    let points = 0, misses = 0;
    targets.forEach((_, i) => {
      const best = this.shots.filter((s) => s.hit?.target === i).map((s) => s.hit.points).sort((a, b) => b - a).slice(0, need);
      misses += need - best.length;
      points += best.reduce((a, b) => a + b, 0) + (need - best.length) * CONFIG.score.miss;
    });
    const times = this.shots.map((s) => s.t), time = times.at(-1) ?? 0;
    return { points, misses, time, first: times[0] ?? 0, splits: times.slice(1).map((t, i) => t - times[i]), factor: time ? Math.max(0, points) / time : 0 };
  }
}

/** Remembers where the gun has been pointing, in a fixed block of memory so it never causes a pause. */
export class Trace {
  #size = 256; #data = new Float64Array(this.#size * 3); #n = 0;
  add(t, p) { this.#data.set([t, p.x, p.y], (this.#n++ % this.#size) * 3); }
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

/** How far, and which way, the aim moved on the target during the last part of the trigger pull. */
export function pullMovement(path) {
  const pre = path.filter((p) => p.t <= 0);
  if (pre.length < 2) return null;
  const end = pre.at(-1), from = pre.findLast((p) => p.t <= -CONFIG.trace.pull) ?? pre[0];
  const x = end.x - from.x, y = end.y - from.y, size = Math.hypot(x, y), side = size * 0.38;
  return { x, y, size, direction: [Math.abs(y) > side && (y > 0 ? 'up' : 'down'), Math.abs(x) > side && (x > 0 ? 'right' : 'left')].filter(Boolean).join(' and ') };
}
