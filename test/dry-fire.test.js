import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../dry-fire/src/config.js';
import { Game, cleanSettings } from '../dry-fire/src/game.js';
import { Run, Trace, crossing, hitTest, pullMovement, scoreAt } from '../dry-fire/src/rules.js';

const drill = (id) => CONFIG.drills.find((d) => d.id === id);
const hit = (target, points = 5) => ({ target, points, x: 0, y: 0 });
const FRAME = 1000 / 90;
function live(id) {
  const r = new Run(drill(id), () => 0);
  r.update(0, true); assert.equal(r.update(700, true), 'standby'); assert.equal(r.update(1900, true), 'live');
  return r;
}
/** A game with a clock and a log of everything it emits. */
function rig(settings, random = () => 0) {
  const g = new Game(settings, random), log = [], s = { g, log, now: 0, input: { aim: { x: 0, y: 1.35 }, lowered: false } };
  for (const t of ['setup', 'status', 'shot', 'empty', 'reload', 'reloaded', 'clear', 'settings']) g.on(t, (d) => log.push([t, d]));
  s.run = (ms, input = {}) => { Object.assign(s.input, input); for (const end = s.now + ms; s.now < end;) { s.now += FRAME; g.update(s.now, s.input); } return s; };
  s.fire = () => { g.trigger(s.now); return s.run(FRAME); };
  s.count = (t) => log.filter((e) => e[0] === t).length;
  g.configure({});
  return s;
}
const toLive = (s) => { s.g.start(); s.run(2100, { lowered: true }); assert.equal(s.g.run.state, 'live'); return s.run(300, { lowered: false }); };

test('paper scores by zone, and touching a line gets the better score', () => {
  for (const [x, y, want] of [[0, 0, 5], [0.079, 0, 5], [0.09, 0, 3], [0.2, 0, 1], [0, 0.27, 5], [0.24, 0, 0]]) assert.equal(scoreAt('paper', x, y), want);
});
test('a shot is followed to the target line, and shots away from it miss', () => {
  const p = crossing({ x: 0, y: 1.35, z: 0 }, { x: 0.1, y: 0, z: -1 }, 9);
  assert.ok(Math.abs(p.x - 0.9) < 1e-9);
  assert.equal(hitTest(p, drill('transitions').targets).target, 2);
  assert.equal(crossing({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, 9), null);
});
test('a fallen plate cannot be hit again', () => {
  const { targets } = drill('plates'), p = targets[1];
  assert.equal(hitTest(p, targets).target, 1);
  assert.equal(hitTest(p, targets, new Set([1])), null);
});
test('Bill Drill ends on the sixth shot with times, splits and a miss penalty', () => {
  const r = live('bill');
  for (let i = 0; i < 6; i++) { r.shot(3400 + i * 200, i === 5 ? null : hit(0)); assert.equal(r.over, i === 5); }
  const s = r.result();
  assert.deepEqual([s.first, s.time, s.splits.length, s.points, s.misses, s.factor], [1.5, 2.5, 5, 15, 1, 6]);
});
test('extra shots on one target do not make up for another', () => {
  const r = live('transitions');
  [0, 0, 0, 1, 1, 2].forEach((t, i) => r.shot(3000 + i * 100, hit(t)));
  assert.equal(r.state, 'done'); assert.equal(r.result().points, 15); assert.equal(r.result().misses, 1);
});
test('the trace reports which way the pull moved the shot, even after its memory wraps', () => {
  const t = new Trace();
  for (let ms = -5000; ms <= 700; ms += 10) t.add(ms, { x: 0, y: ms > 400 && ms <= 500 ? -(ms - 400) / 2000 : 0 });
  const m = pullMovement(t.around(500));
  assert.equal(m.direction, 'down'); assert.ok(Math.abs(m.size - 0.05) < 1e-9);
});
test('damaged saved settings fall back to defaults', () => {
  for (const bad of [null, 'x', { drill: 'gone', yards: 8, sight: 1, align: { right: [NaN, 0, 0, 1], left: [0, 0, 0, 0] }, best: { a: 'x' } }]) {
    assert.deepEqual(cleanSettings(bad), { ...CONFIG.defaults, align: {}, best: {} });
  }
});
test('raising the gun or firing before the beep is a false start, and lowering it begins again', () => {
  const s = rig({ drill: 'draw' });
  s.g.start(); s.run(900, { lowered: true }); assert.equal(s.g.run.state, 'standby');
  s.run(50, { lowered: false }); assert.equal(s.g.run.state, 'false'); assert.equal(s.g.best, undefined);
  s.run(CONFIG.run.rest + 100, { lowered: true }); assert.equal(s.g.run.state, 'ready');
  s.run(800); s.fire(); assert.equal(s.g.run.state, 'false');
});
test('a full plate run scores, saves a best and starts again when lowered', () => {
  const s = toLive(rig({ drill: 'plates' }));
  for (const { x, y } of drill('plates').targets) { s.run(200, { aim: { x, y } }); s.fire(); }
  assert.equal(s.g.run.state, 'done'); assert.equal(s.g.run.result().points, 30); assert.ok(s.g.best > 0);
  s.run(200); assert.ok(s.g.lastShot);
  s.run(CONFIG.run.rest + 200, { lowered: true }); assert.equal(s.g.run.shots.length, 0); assert.equal(s.g.lastShot, null);
});
test('a pull just before the reload ends still fires, and an early one does not', () => {
  const s = rig({}); s.fire(); s.run(200);
  s.g.reload(s.now); s.run(100); s.g.trigger(s.now); s.run(600); assert.equal(s.count('shot'), 1);
  s.fire(); s.run(200); s.g.reload(s.now); s.run(CONFIG.gun.reload - 80); s.g.trigger(s.now); s.run(200);
  assert.equal(s.count('shot'), 3); assert.equal(s.g.rounds, CONFIG.gun.magazine - 1);
});
test('an empty gun clicks', () => {
  const s = rig({});
  for (let i = 0; i <= CONFIG.gun.magazine; i++) { s.fire(); s.run(100); }
  assert.equal(s.count('shot'), CONFIG.gun.magazine); assert.equal(s.count('empty'), 1);
});
test('losing the controller cancels a timed run, but a brief dropout does not', () => {
  const s = toLive(rig({ drill: 'bill' }));
  s.run(200, { tracked: false, aim: null }); s.run(50, { tracked: true, aim: { x: 0, y: 1.35 } }); assert.equal(s.g.run.state, 'live');
  s.run(600, { tracked: false, aim: null }); assert.equal(s.g.mode, 'idle'); assert.equal(s.g.run, null);
});
test('a buffered shot does not carry over a restart, and stop leaves aligning', () => {
  const s = toLive(rig({ drill: 'bill' })); s.fire(); s.g.trigger(s.now); s.g.start(); s.run(300);
  assert.equal(s.g.rounds, CONFIG.gun.magazine);
  s.g.align(); s.fire(); assert.equal(s.count('shot'), 1);
  s.g.stop(); assert.equal(s.g.mode, 'idle');
});
test('simulation: 500 sessions of random input never reach a broken state', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, seen = new Set();
  for (let n = 0; n < 500; n++) {
    const s = rig({ drill: CONFIG.drills[n % 5].id, yards: CONFIG.yards[n % 6] }, rnd), { g } = s;
    s.g.start();
    for (let i = 0; i < 60; i++) {
      const r = rnd();
      if (r < 0.03) g.start(); else if (r < 0.05) g.stop(); else if (r < 0.06) g.align(); else if (r < 0.07) g.clear();
      else if (r < 0.09) g.configure({ drill: CONFIG.drills[Math.floor(rnd() * 5)].id }); else if (r < 0.12) g.reload(s.now);
      else if (r < 0.7 && (g.run?.state !== 'standby' || r < 0.13)) g.trigger(s.now);
      const lowered = g.run?.state === 'live' ? false : rnd() < 0.97, t = g.drill.targets[Math.floor(rnd() * g.drill.targets.length)];
      s.run(rnd() * 400, { lowered, tracked: rnd() > 0.02, aim: rnd() < 0.05 ? null : { x: t.x + (rnd() - 0.5) * 0.3, y: t.y + (rnd() - 0.5) * 0.3 } });
      assert.ok(g.rounds >= 0 && g.rounds <= CONFIG.gun.magazine);
      assert.ok(g.mode !== 'playing' || g.run); assert.ok(g.note);
      if (g.run) { const q = g.run.result(); assert.ok(Object.values(q).flat().every(Number.isFinite)); assert.ok(q.splits.every((x) => x > 0)); seen.add(g.run.state); }
    }
  }
  assert.deepEqual([...seen].sort(), ['done', 'false', 'live', 'ready', 'standby']);
});
