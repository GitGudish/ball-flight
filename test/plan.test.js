import test from 'node:test';
import assert from 'node:assert/strict';
import { offset, distance } from '../src/geo.js';
import { hazards, layUp, greenFrom, progress } from '../src/plan.js';

const O = { lat: 33.8, lng: -118.03 }, at = (x, y) => offset(O, 0.7, x, y);
const box = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
const line = [O, at(0, 400)];
const near = (a, b, d = 1.5) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);

test('hazards: reach, carry and side', () => {
  const l = hazards(O, line, [
    { kind: 'water_hazard', line: box(-80, 150, 80, 170) }, { kind: 'bunker', line: box(15, 200, 25, 212) },
    { kind: 'bunker', line: box(-20, 385, -10, 395) }, { kind: 'bunker', line: box(60, 200, 70, 210) }, { kind: 'fairway', line: box(-15, 50, 15, 380) },
  ]);
  assert.deepEqual(l.map((h) => [h.kind, h.side, h.greenside]), [['Water', 'across', false], ['Bunker', 'right', false], ['Bunker', 'left', true]]);
  near(l[0].reach, 150); near(l[0].carry, 170);
  near(l[1].reach, Math.hypot(20, 200) - 0.1); near(l[1].carry, Math.hypot(20, 212));
});
test('hazards behind the ball are left out', () => {
  const a = [{ kind: 'bunker', line: box(5, 100, 15, 110) }, { kind: 'bunker', line: box(5, 250, 15, 260) }];
  assert.equal(hazards(at(0, 180), line, a).length, 1);
  near(hazards(at(0, 180), line, a)[0].reach, 70.7);
});
test('lay-up follows a bend and sees trouble', () => {
  const bent = [O, at(0, 220), at(150, 220)], p = layUp(O, bent, 100);
  near(distance(p.at, at(50, 220)), 0); near(p.carry, Math.hypot(50, 220));
  assert.equal(layUp(at(20, 220), bent, 100), null); // already there
  const h = hazards(O, line, [{ kind: 'bunker', line: box(-5, 305, 5, 315) }]);
  assert.equal(layUp(O, line, 100, h).trouble.kind, 'Bunker');
  assert.equal(layUp(O, line, 150, h).trouble, null);
});
test('green front, middle and back', () => {
  const g = greenFrom(O, line, [{ kind: 'green', line: box(-10, 388, 10, 415) }]);
  near(g.front, 388); near(g.middle, 400); near(g.back, 415);
  assert.equal(greenFrom(O, line, []).front, null);
  near(progress(line, at(7, 90)).off, 7);
});
