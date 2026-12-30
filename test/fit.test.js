import test from 'node:test';
import assert from 'node:assert/strict';
import { flight, simulate, at, matchFinish, clubShot, CLUBS, MPH, YD } from '../src/physics.js';
import { makeCamera, ballBox } from '../src/camera.js';
import { findBall, ballSize, locate, anchors, cameraMove, toFrame, toRef } from '../src/detect.js';
import { track } from '../src/fit.js';

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const W = 1080, H = 1920;
const cam = () => makeCamera({ width: W, height: H, fov: 65, camHeight: 1.2, targetDist: 180, ball: { x: 560, y: 1500 }, target: { x: 520, y: 1000 } });

function film(shot, { fps = 60, clutter = 25, seenFor = 1.1, drop = 0.15, late = 0 } = {}) {
  const c = cam(), path = simulate(shot), frames = [];
  for (let i = 1; i <= fps * 1.6; i++) {
    const t = i / fps, blobs = [];
    for (let k = 0; k < clutter; k++) blobs.push({ x: rnd() * W, y: rnd() * H });
    if (t < seenFor && rnd() > drop) {
      const q = at(path, t), s = c.project(c.ballPos.x + q.x, c.ballPos.y + q.y, q.z);
      if (s) blobs.push({ x: s.x + gauss() * 0.7, y: s.y + gauss() * 0.7 });
    }
    frames.push({ t: t + late, blobs });
  }
  return { c, frames };
}

test('carry matches published tour averages', () => {
  for (const [mph, vla, spin, yd] of [[167, 10.9, 2686, 275], [120, 16.3, 7097, 172], [102, 24.2, 9304, 136], [140, 13.2, 2611, 218]]) {
    const c = flight({ speed: mph * MPH, vla, spin }).carry / YD;
    assert.ok(Math.abs(c / yd - 1) < 0.05, `${mph} mph: ${c}`);
  }
});

test('positive axis curves right', () => {
  const s = { speed: 65, vla: 12, spin: 3000 };
  assert.ok(flight({ ...s, axis: 8 }).land.x > 5);
  assert.ok(flight({ ...s, axis: -8 }).land.x < -5);
  assert.ok(flight({ ...s, hla: 5 }).land.x > 5);
});

test('camera reproduces both calibration taps', () => {
  const c = cam();
  const b = c.project(c.ballPos.x, c.ballPos.y, 0), t = c.project(0, 180, 0);
  assert.ok(Math.hypot(b.x - 560, b.y - 1500) < 0.5);
  assert.ok(Math.hypot(t.x - 520, t.y - 1000) < 0.5);
});

test('matchFinish ends on the given spot', () => {
  const f = matchFinish(clubShot(CLUBS[0]), { x: -14, y: 201 });
  assert.ok(Math.hypot(f.finish.x + 14, f.finish.y - 201) < 0.5);
});

test('recovers direction from cluttered detections', () => {
  for (const [i, dv, dl, hla, axis, fps] of [[0, 1.05, -1, 4, 3, 60], [7, 0.95, 2, -6, -4, 60], [4, 1, 1, 1, 0, 30], [10, 0.93, -2, 8, 5, 30]]) {
    const club = clubShot(CLUBS[i]);
    const shot = { speed: club.speed * dv, vla: club.vla + dl, hla, axis, spin: club.spin };
    const { c, frames } = film(shot, { fps, late: 0.006 });
    const r = track(frames, c, club, W, H);
    assert.ok(r, `${CLUBS[i].name} found`);
    const truth = flight(shot);
    console.log(CLUBS[i].name, 'hla', hla, r.shot.hla.toFixed(1), 'vla', shot.vla, r.shot.vla.toFixed(1), 'axis', axis, r.shot.axis.toFixed(1),
      'total', truth.total.toFixed(0), r.total.toFixed(0), 'miss', (r.finish.x - truth.finish.x).toFixed(1), 'err', r.error.along.toFixed(0), r.error.across.toFixed(0), 'n', r.matches.length);
    assert.ok(Math.abs(r.shot.hla - hla) < 1.2);
    assert.ok(Math.abs(r.shot.vla - shot.vla) < 2);
    assert.ok(Math.abs(r.total / truth.total - 1) < 0.12);
  }
});

test('finds nothing when there is no ball', () => {
  let hits = 0;
  for (let i = 0; i < 24; i++) {
    const { c, frames } = film(clubShot(CLUBS[0]), { seenFor: 0, clutter: i % 3 ? 40 : 120, fps: i % 2 ? 60 : 30 });
    if (track(frames, c, clubShot(CLUBS[0]), W, H)) hits++;
  }
  assert.equal(hits, 0);
});

test('finds the ball in the guide box and notices when it goes', () => {
  const view = { width: W, height: H, fov: 65, camHeight: 1.2, targetDist: 180, target: { x: 540, y: 1040 } };
  const box = ballBox(view), g = new Uint8Array(W * H);
  assert.ok(box.y1 < H && box.y0 > 1040);
  const grass = () => { for (let i = 0; i < g.length; i++) g[i] = 90 + rnd() * 40; };
  const disc = (cx, cy, rx, ry, v) => { for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) g[y * W + x] = v; };
  const bx = Math.round((box.x0 + box.x1) / 2) + 30, by = Math.round((box.y0 + box.y1) / 2);
  grass();
  assert.equal(findBall(g, W, H, box), null);
  disc(bx - 120, by, 60, 6, 240); // a white shoe or line is not a ball
  assert.equal(findBall(g, W, H, box), null);
  disc(bx, by, 9, 9, 235);
  const b = findBall(g, W, H, box);
  assert.ok(b && Math.hypot(b.x - bx, b.y - by) < 1);
  assert.ok(locate(g, W, H, { ...b, x: b.x + 15, y: b.y - 12 }, 24));
  grass();
  assert.equal(locate(g, W, H, b, 24), null);
});

test('tracks the ball when it is only seen for half a second', () => {
  const club = clubShot(CLUBS[7]), shot = { ...club, hla: -3 };
  let ok = 0;
  for (let i = 0; i < 6; i++) {
    const { c, frames } = film(shot, { fps: 30, clutter: 60, seenFor: 0.55, drop: 0.2 });
    const r = track(frames, c, club, W, H);
    if (r && Math.abs(r.shot.hla + 3) < 1.5) ok++;
  }
  assert.ok(ok >= 5, `${ok} of 6`);
});

test('follows hand-held movement and tilt', () => {
  const g = new Uint8Array(W * H), cur = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 6) for (let x = 0; x < W; x += 6) { const v = 60 + rnd() * 120; for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) g[(y + j) * W + x + i] = v; }
  const move = { dx: 38, dy: -51, a: 0.012 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = toRef(move, x, y, W, H), u = Math.round(q.x), v = Math.round(q.y); if (u >= 0 && v >= 0 && u < W && v < H) cur[y * W + x] = g[v * W + u]; }
  const m = cameraMove(g, anchors(g, W, H), cur, W, H);
  for (const [x, y] of [[200, 300], [900, 1500]]) {
    const a = toFrame(m, x, y, W, H), b = toFrame(move, x, y, W, H);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1.5, JSON.stringify(m));
  }
});

test('reads distance and phone height from the size of the ball', () => {
  for (const [dist, height] of [[2.6, 1.5], [3, 1.5], [4.5, 1.5], [1.2, 0.2], [2, 0.2], [3, 0.2], [4, 0.2]]) {
    const V = { width: W, height: H, fov: 65, targetDist: 180, target: { x: 540, y: 1000 } };
    const c = makeCamera({ ...V, camHeight: height }), p = c.project(0.1, dist, 0), R = (c.f * 0.02135) / p.depth;
    const g = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - p.x, y - p.y), cover = Math.max(0, Math.min(1, (R + 0.9 - d) / 1.8)); // soft edge
      const lit = y > p.y + R * 0.4 ? 150 : 225; // the underside is in shadow
      g[y * W + x] = 80 + 14 * Math.sin(x * 0.7) * Math.sin(y * 0.4) + (lit - 80) * cover + gauss() * 5;
    }
    const b = findBall(g, W, H, { x0: p.x - 90, x1: p.x + 80, y0: p.y - 80, y1: p.y + 90, diameter: 21 });
    assert.ok(b, `found at ${dist}`);
    // A wrong idea of the phone's height must not matter.
    const s = makeCamera({ ...V, camHeight: 0.8 }).bySize(b, ballSize(g, W, H, b));
    console.log(dist, height, '->', s.dist.toFixed(2), s.height.toFixed(2));
    assert.ok(Math.abs(s.dist / Math.hypot(0.1, dist) - 1) < 0.12);
    assert.ok(Math.abs(s.height / height - 1) < 0.16);
  }
});
