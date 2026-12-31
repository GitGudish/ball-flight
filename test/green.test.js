import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { offset, bearing, distance } from '../src/geo.js';
import { inside } from '../src/course.js';
import { slopeAt, putt, slopesFor, unpack, loadSlopes } from '../src/green.js';
import { KNOWN } from '../src/known.js';

const at = { lat: 33.8, lng: -118 }, n = 21;
const tilt = (e, nn) => ({ at, x0: -10, y0: -10, cols: n, step: 1, e: Array(n * n).fill(e), n: Array(n * n).fill(nn) });
const near = (a, b, d = 1e-4) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);
const dir = new URL('../slopes/', import.meta.url), read = (f) => JSON.parse(readFileSync(new URL(f, dir)));

test('a green that rises to the north', () => {
  const g = tilt(0, 0.02), p = (x, y) => offset(at, 0, x, y);
  let r = putt(g, p(0, -5), p(0, 5)); near(r.length, 10, 0.01); near(r.up, 0.02); near(r.right, 0);
  r = putt(g, p(0, 5), p(0, -5)); near(r.up, -0.02);
  r = putt(g, p(-5, 0), p(5, 0)); near(r.up, 0); near(r.right, -0.02); // facing east, north is left: high left, breaks right
  assert.equal(putt(g, p(0, 0), p(0, 14)), null);
  assert.equal(slopeAt(g, p(30, 0)), null);
});
test('Cruiser: fetched by place, covered, and hole 1 falls to the front', async () => {
  const real = globalThis.fetch; let asked = 0;
  globalThis.fetch = async (u) => { asked++; try { const t = readFileSync(u, 'utf8'); return { ok: true, json: async () => JSON.parse(t) }; } catch { return { ok: false, status: 404 }; } };
  const pins = KNOWN[0].holes.map((h) => h.line.at(-1));
  assert.equal(await loadSlopes(pins), true);
  const first = asked;
  assert.equal(await loadSlopes(pins), false); assert.equal(asked, first); // kept
  assert.equal(await loadSlopes([{ lat: 51.5, lng: 0 }]), false); // nothing there
  globalThis.fetch = real;
  for (const h of KNOWN[0].holes) {
    const pin = h.line.at(-1), g = slopesFor(pin);
    assert.ok(g && inside(pin, g.line) && slopeAt(g, pin), h.ref);
  }
  const [tee, pin] = KNOWN[0].holes[0].line, brg = bearing(tee, pin);
  assert.ok(putt(slopesFor(pin), offset(pin, brg, 0, -6), offset(pin, brg, 0, 6)).up > 0.015);
  assert.equal(slopesFor({ lat: 33.9, lng: -118 }), null);
});
test('every stored green is sound and filed where it will be looked for', () => {
  const index = read('index.json'), files = readdirSync(dir).filter((f) => f !== 'index.json').map((f) => f.replace('.json', ''));
  assert.deepEqual([...files].sort(), [...index].sort());
  let count = 0;
  for (const k of index) for (const raw of read(`${k}.json`)) {
    const g = unpack(raw), on = g.e.filter((v) => v !== null).length;
    count++;
    assert.equal(k, `${Math.floor(g.at.lat / 0.05 + 1e-9)}_${Math.floor(g.at.lng / 0.05 + 1e-9)}`);
    assert.equal(g.e.length, g.n.length); assert.equal(g.e.length % g.cols, 0);
    assert.ok(on >= 8 && g.line.length > 2 && g.year >= 2011, `${k}: ${on}`);
    assert.ok(distance(g.at, g.line[0]) < 80, k);
  }
  assert.ok(count > 1000, String(count));
});
