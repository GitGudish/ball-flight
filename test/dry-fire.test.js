import test from 'node:test';
import assert from 'node:assert/strict';
import { DRILLS, Run, Trace, crossing, hitTest, pullMovement, scoreAt } from '../dry-fire/src/rules.js';

const drill = (id) => DRILLS.find((d) => d.id === id);
const hit = (target, points = 5) => ({ target, points, x: 0, y: 0 });
function live(id) {
  const r = new Run(drill(id), { random: () => 0 });
  r.update(0, true); assert.equal(r.update(700, true), 'standby'); assert.equal(r.update(1900, true), 'live');
  return r;
}

test('paper scores by zone, and touching a line gets the better score', () => {
  assert.equal(scoreAt('paper', 0, 0), 5);
  assert.equal(scoreAt('paper', 0.079, 0), 5);
  assert.equal(scoreAt('paper', 0.09, 0), 3);
  assert.equal(scoreAt('paper', 0.2, 0), 1);
  assert.equal(scoreAt('paper', 0, 0.27), 5);
  assert.equal(scoreAt('paper', 0.24, 0), 0);
});
test('a shot is followed to the target line, and shots away from it miss', () => {
  const p = crossing({ x: 0, y: 1.35, z: 0 }, { x: 0.1, y: 0, z: -1 }, 9);
  assert.ok(Math.abs(p.x - 0.9) < 1e-9);
  assert.equal(hitTest(p, drill('transitions').targets).target, 2);
  assert.equal(crossing({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, 9), null);
});
test('a fallen plate cannot be hit again', () => {
  const { targets } = drill('plates'), p = { x: targets[1].x, y: targets[1].y };
  assert.equal(hitTest(p, targets).target, 1);
  assert.equal(hitTest(p, targets, new Set([1])), null);
});
test('raising the gun before the beep is a false start', () => {
  const r = new Run(drill('draw'), { random: () => 0 });
  r.update(0, true); r.update(700, true);
  assert.equal(r.update(900, false), 'false');
});
test('Bill Drill ends on the sixth shot with times, splits and a miss penalty', () => {
  const r = live('bill');
  for (let i = 0; i < 6; i++) assert.equal(r.shot(1900 + 1500 + i * 200, i === 5 ? null : hit(0)), i === 5);
  const s = r.result();
  assert.equal(s.first, 1.5); assert.equal(s.time, 2.5); assert.equal(s.splits.length, 5);
  assert.equal(s.points, 15); assert.equal(s.misses, 1); assert.equal(s.factor, 6);
});
test('extra shots on one target do not make up for another', () => {
  const r = live('transitions');
  [0, 0, 0, 1, 1, 2].forEach((t, i) => r.shot(3000 + i * 100, hit(t)));
  assert.equal(r.state, 'done'); assert.equal(r.result().points, 15); assert.equal(r.result().misses, 1);
});
test('plates run until all are down', () => {
  const r = live('plates');
  r.shot(2500, null);
  for (let i = 0; i < 6; i++) r.shot(3000 + i * 100, hit(i));
  assert.equal(r.state, 'done'); assert.equal(r.result().points, 30);
});
test('the trace reports which way the pull moved the shot', () => {
  const t = new Trace();
  for (let ms = 0; ms <= 600; ms += 10) t.add(ms, { x: 0, y: ms > 400 && ms <= 500 ? -(ms - 400) / 2000 : 0 });
  const m = pullMovement(t.around(500));
  assert.equal(m.direction, 'down'); assert.ok(Math.abs(m.size - 0.05) < 1e-9);
});
