// Targets, scoring, drills and the shot timer. No graphics or headset code here, so it all runs in tests.
// Units are metres and milliseconds. The shooter stands at the origin facing -Z.
export const YARD = 0.9144, BULLET = 0.0045, MISS = -10;
export const PAPER = {
  w: 0.45, h: 0.75,
  zones: [ // best first
    { points: 5, w: 0.15, h: 0.28, y: 0 },
    { points: 5, w: 0.10, h: 0.08, y: 0.27 },
    { points: 3, w: 0.30, h: 0.46, y: 0 },
    { points: 1, w: 0.45, h: 0.75, y: 0 },
  ],
};
export const PLATE_R = 0.1;

const paper = (x) => ({ kind: 'paper', x, y: 1.35 });
const plate = (x) => ({ kind: 'plate', x, y: 1.25 });
export const DRILLS = [
  { id: 'practice', name: 'Free practice', info: 'No timer. Shoot as much as you like.', targets: [paper(0)] },
  { id: 'draw', name: 'Draw, one shot', info: 'On the beep, draw and fire one good shot.', targets: [paper(0)], each: 1 },
  { id: 'bill', name: 'Bill Drill', info: 'On the beep, draw and fire six shots.', targets: [paper(0)], each: 6 },
  { id: 'transitions', name: 'Transitions', info: 'Two shots on each of three targets.', targets: [paper(-0.9), paper(0), paper(0.9)], each: 2 },
  { id: 'plates', name: 'Plate rack', info: 'Knock down all six plates.', targets: [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75].map(plate) },
];

/** Points for a hit at (x, y) from the target's centre. Touching a line earns the better score. 0 is off the target. */
export function scoreAt(kind, x, y) {
  if (kind === 'plate') return Math.hypot(x, y) <= PLATE_R + BULLET ? 5 : 0;
  const z = PAPER.zones.find((z) => Math.abs(x) <= z.w / 2 + BULLET && Math.abs(y - z.y) <= z.h / 2 + BULLET);
  return z ? z.points : 0;
}

/** Where a straight line from o along d crosses the target line `dist` metres downrange, or null if it never does. */
export function crossing(o, d, dist) {
  if (d.z >= -1e-6) return null;
  const t = (-dist - o.z) / d.z;
  return t > 0 ? { x: o.x + d.x * t, y: o.y + d.y * t } : null;
}

/** What a shot crossing the target line at p hits: { target, x, y, points }, or null for a miss. */
export function hitTest(p, targets, down = new Set()) {
  if (!p) return null;
  for (let i = 0; i < targets.length; i++) {
    if (down.has(i)) continue;
    const x = p.x - targets[i].x, y = p.y - targets[i].y, points = scoreAt(targets[i].kind, x, y);
    if (points) return { target: i, x, y, points };
  }
  return null;
}

/**
 * One timed attempt.
 * ready: waiting for the gun to be lowered. standby: random wait. live: beep has gone. Then done or false.
 */
export class Run {
  constructor(drill, { random = Math.random, limit = 30000 } = {}) {
    Object.assign(this, { drill, random, limit, state: 'ready', shots: [], down: new Set() });
  }
  /** Call every frame. Returns the new state when it changes, otherwise null. */
  update(now, lowered) {
    const from = this.state;
    if (from === 'ready') {
      if (!lowered) this.since = null;
      else if ((this.since ??= now) + 700 <= now) { this.state = 'standby'; this.beepAt = now + 1200 + this.random() * 2500; }
    } else if (from === 'standby') {
      if (!lowered) this.state = 'false';
      else if (now >= this.beepAt) { this.state = 'live'; this.start = now; }
    } else if (from === 'live' && now - this.start > this.limit) this.state = 'done';
    return this.state === from ? null : this.state;
  }
  /** Record a shot. Returns true if it finished the drill. */
  shot(now, hit) {
    if (this.state === 'standby') { this.state = 'false'; return true; }
    if (this.state !== 'live') return false;
    this.shots.push({ t: (now - this.start) / 1000, hit });
    const { targets, each } = this.drill;
    if (hit && !each) this.down.add(hit.target);
    if (each ? this.shots.length >= each * targets.length : this.down.size === targets.length) this.state = 'done';
    return this.state === 'done';
  }
  result() {
    const { targets, each } = this.drill, need = each || 1;
    let points = 0, misses = 0;
    targets.forEach((_, i) => {
      const best = this.shots.filter((s) => s.hit?.target === i).map((s) => s.hit.points).sort((a, b) => b - a).slice(0, need);
      points += best.reduce((a, b) => a + b, 0) + (need - best.length) * MISS;
      misses += need - best.length;
    });
    const times = this.shots.map((s) => s.t), time = times.at(-1) ?? 0;
    return {
      points, misses, time, first: times[0] ?? 0, splits: times.slice(1).map((t, i) => t - times[i]),
      factor: time ? Math.max(0, points) / time : 0,
    };
  }
}

/** Remembers where the gun has been pointing, so each shot can show the aim before and after it. */
export class Trace {
  constructor(keep = 1500) { this.keep = keep; this.points = []; }
  add(t, p) {
    if (p) this.points.push({ t, x: p.x, y: p.y });
    while (this.points.length && this.points[0].t < t - this.keep) this.points.shift();
  }
  around(t, before = 400, after = 150) {
    return this.points.filter((p) => p.t >= t - before && p.t <= t + after).map((p) => ({ ...p, t: p.t - t }));
  }
}

/** How far the aim moved on the target in the last 100 ms before the shot. */
export function pullMovement(trace) {
  const pre = trace.filter((p) => p.t <= 0);
  if (pre.length < 2) return null;
  const end = pre.at(-1), from = pre.findLast((p) => p.t <= -100) ?? pre[0];
  const x = end.x - from.x, y = end.y - from.y, size = Math.hypot(x, y);
  const words = [Math.abs(y) > size * 0.38 && (y > 0 ? 'up' : 'down'), Math.abs(x) > size * 0.38 && (x > 0 ? 'right' : 'left')];
  return { x, y, size, direction: words.filter(Boolean).join(' and ') };
}
