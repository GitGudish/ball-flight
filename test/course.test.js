import test from 'node:test';
import assert from 'node:assert/strict';
import { findCourse, findPlaces, knownPlaces, parseCourse, parsePlaces, holeAt, otherTee, inside } from '../src/course.js';
import { distance, offset } from '../src/geo.js';
import { KNOWN } from '../src/known.js';
import { overpass, places, O } from './course-data.js';

const at = (x, y) => offset(O, 0, x, y);

test('picks the course you are on, not the one next door', () => {
  const c = parseCourse(overpass(), at(0, 5));
  assert.equal(c.name, 'Pine Test GC');
  assert.deepEqual(c.holes.map((h) => h.ref), ['1', '2', '10']);
  assert.equal(c.holes[0].par, 4);
  assert.ok(c.areas.some((a) => a.kind === 'green') && c.areas.some((a) => a.kind === 'water_hazard'));
  assert.equal(parseCourse(overpass(), at(900, 100)).name, 'Next Door Links');
  assert.equal(parseCourse(overpass(), at(-120, -60)).name, 'Pine Test GC'); // in the car park
  assert.ok(!inside(at(900, 100), [at(0, 0), at(10, 0), at(10, 10)]));
});

test('copes with holes that no course boundary contains, and with nothing at all', () => {
  const json = overpass();
  json.elements = json.elements.filter((e) => !e.tags.leisure);
  assert.equal(parseCourse(json, at(0, 0)).holes.length, 4);
  assert.deepEqual(parseCourse({}, at(0, 0)), { name: '', holes: [], areas: [] });
});

test('follows the player from hole to hole', () => {
  const { holes } = parseCourse(overpass(), at(0, 0));
  assert.equal(holeAt(holes, at(3, 2)), 0); // first tee
  assert.equal(holeAt(holes, at(10, 180), 0), 0); // down the fairway
  assert.equal(holeAt(holes, at(55, 200), 0), 0); // passing the 10th tee mid-hole
  assert.equal(holeAt(holes, at(5, 345), 0), 0); // on the green
  assert.equal(holeAt(holes, at(60, 372), 0), 1); // second tee
  assert.equal(holeAt(holes, at(130, 200)), 1); // started part way down the 2nd
  assert.equal(holeAt(holes, at(-600, -600), 1), 1); // clubhouse: stay put
});

test('lists nearby courses and ranges, nearest first', () => {
  const l = parsePlaces(places(), at(0, 5));
  assert.deepEqual(l.map((p) => [p.name, p.range]), [['Pine Test GC', false], ['Swing Barn', true], ['Next Door Links', false]]);
  assert.equal(l[0].away, 0);
  assert.ok(Math.abs(l[2].away - 700) < 5);
  assert.equal(parsePlaces(places(), at(450, 300))[0].name, 'Swing Barn');
});

test('opens the course that was chosen, even beside a nearer one', () => {
  assert.equal(parseCourse(overpass(), at(0, 5), 'Next Door Links').name, 'Next Door Links');
  const json = overpass();
  json.elements = json.elements.filter((e) => e.tags.par !== '5');
  assert.equal(parseCourse(json, at(900, 100), 'Next Door Links').holes.length, 0); // not a neighbour's holes
});

test('Cruiser is built in with nine holes that match its scorecard', async () => {
  const [p] = knownPlaces({ lat: 33.79637, lng: -118.03485 });
  assert.equal(p.away, 0);
  const c = await findCourse(p.centre, p.name);
  assert.deepEqual(c.holes.map((h) => h.par), [4, 3, 3, 3, 4, 4, 3, 3, 4]);
  // Published yardages, forward and White tees.
  const card = [[243, 295], [139, 153], [151, 207], [186, 213], [217, 232], [333, 353], [160, 174], [96, 113], [261, 280]];
  c.holes.forEach((h, i) => {
    const yd = h.line.slice(1).reduce((s, q, j) => s + distance(h.line[j], q), 0) / 0.9144;
    assert.ok(yd > card[i][0] - 5 && yd < card[i][1] + 5, `hole ${h.ref}: ${yd}`);
  });
  assert.equal(knownPlaces({ lat: 40, lng: -100 }).length, 0);
});

test('a course opened once reopens without the map service', async () => {
  const box = {}; let calls = 0;
  globalThis.localStorage = { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v; } };
  const real = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return { ok: true, json: async () => overpass() }; };
  try {
    const first = await findCourse(at(0, 5), 'Pine Test GC');
    globalThis.fetch = async () => { throw new Error('no signal'); };
    assert.deepEqual(await findCourse(at(0, 5), 'Pine Test GC'), first);
    assert.equal(calls, 1);
    assert.deepEqual((await findPlaces(at(0, 5))).map((p) => p.name), ['Pine Test GC']);
    await assert.rejects(findCourse(at(900, 5), 'Next Door Links'));
  } finally { globalThis.fetch = real; delete globalThis.localStorage; }
});

test('walking a course in order never shows a hole out of order', () => {
  // The walk from Cruiser's 1st green to its 2nd tee passes the 9th tee.
  for (const { name, holes } of KNOWN) {
    const seen = [0];
    let was = 0;
    const walk = (a, b) => {
      const n = Math.max(1, Math.ceil(distance(a, b) / 4));
      for (let k = 0; k <= n; k++) {
        const i = holeAt(holes, { lat: a.lat + ((b.lat - a.lat) * k) / n, lng: a.lng + ((b.lng - a.lng) * k) / n }, was);
        if (i !== was) { was = i; seen.push(i); }
      }
    };
    holes.forEach((h, i) => {
      h.line.slice(1).forEach((p, k) => walk(h.line[k], p));
      if (holes[i + 1]) walk(h.line.at(-1), holes[i + 1].line[0]);
    });
    assert.deepEqual(seen, holes.map((h, i) => i), name);
  }
});

test('offers another hole at its tee, but not the next one or this one', () => {
  const { holes } = KNOWN[0];
  assert.equal(otherTee(holes, holes[8].line[0], 0), 8);
  assert.equal(otherTee(holes, holes[1].line[0], 0), -1);
  assert.equal(otherTee(holes, holes[0].line[0], 0), -1);
});

test('Destroyer is built in with eighteen holes that match its scorecard', () => {
  const { holes, areas } = KNOWN.find((c) => c.name.endsWith('Destroyer'));
  assert.deepEqual(holes.map((h) => h.par), [4, 4, 5, 4, 4, 5, 4, 4, 3, 4, 3, 4, 5, 4, 3, 4, 3, 5]);
  const blue = [371, 332, 532, 375, 366, 570, 407, 391, 182, 371, 180, 368, 516, 422, 167, 444, 221, 565];
  holes.forEach((h, i) => { // measured from the middle of the tees, so a little under the back ones
    const yd = h.line.slice(1).reduce((s, p, k) => s + distance(h.line[k], p), 0) / 0.9144;
    assert.ok(yd > blue[i] - 35 && yd < blue[i] + 15, `hole ${h.ref}: ${Math.round(yd)}`);
    assert.ok(areas.some((a) => a.kind === 'green' && inside(h.line.at(-1), a.line)), `green ${h.ref}`);
  });
});
