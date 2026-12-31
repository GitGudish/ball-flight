import test from 'node:test';
import assert from 'node:assert/strict';
import { offset, bearing } from '../src/geo.js';
import { inside } from '../src/course.js';
import { slopeAt, putt, slopesFor } from '../src/green.js';
import { SLOPES } from '../src/slopes.js';
import { KNOWN } from '../src/known.js';

const at = { lat: 33.8, lng: -118 }, n = 21;
const tilt = (e, nn) => ({ at, x0: -10, y0: -10, cols: n, e: Array(n * n).fill(e), n: Array(n * n).fill(nn) });
const near = (a, b, d = 1e-4) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);

test('a green that rises to the north', () => {
  const g = tilt(0, 20), p = (x, y) => offset(at, 0, x, y);
  let r = putt(g, p(0, -5), p(0, 5)); near(r.length, 10, 0.01); near(r.up, 0.02); near(r.right, 0);
  r = putt(g, p(0, 5), p(0, -5)); near(r.up, -0.02);
  r = putt(g, p(-5, 0), p(5, 0)); near(r.up, 0); near(r.right, -0.02); // facing east, north is left: high left, breaks right
  assert.equal(putt(g, p(0, 0), p(0, 14)), null);
  assert.equal(slopeAt(g, p(30, 0)), null);
});
test('every built-in green has slopes that cover it, and hole 1 falls to the front', () => {
  for (const h of KNOWN[0].holes) {
    const pin = h.line.at(-1), g = slopesFor(SLOPES, pin), ring = KNOWN[0].areas.find((a) => a.kind === 'green' && inside(pin, a.line)).line;
    assert.ok(g && slopeAt(g, pin), h.ref);
    const cells = g.e.filter((v) => v != null).length;
    assert.ok(cells > 250 && cells < 520, `${h.ref}: ${cells}`);
    assert.ok(ring.length > 3);
  }
  const [tee, pin] = KNOWN[0].holes[0].line, g = slopesFor(SLOPES, pin), brg = bearing(tee, pin);
  assert.ok(putt(g, offset(pin, brg, 0, -6), offset(pin, brg, 0, 6)).up > 0.015);
});
