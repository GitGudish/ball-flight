import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../dry-fire/src/config.js';
import { Game, cleanSettings } from '../dry-fire/src/game.js';
import { Player, blocked, limit } from '../dry-fire/src/player.js';
import { Governor, live as liveQuality, pickTier, simpleShadows } from '../dry-fire/src/quality.js';
import { FACTORY, TriggerLearner, levels } from '../dry-fire/src/trigger.js';
import { Run, Trace, place, pullMovement, resolveShot, scoreAt, solids } from '../dry-fire/src/rules.js';

const drill = (id) => CONFIG.drills.find((d) => d.id === id);
const hit = (target, points = 5) => ({ target, points, x: 0, y: 0 });
const FRAME = 1000 / 90;
/** The gun's ray from a spot (eye height by default) to a point. */
const aimAt = (to, from = {}) => { const o = { x: 0, y: 1.6, z: 0, ...from }, d = { x: to.x - o.x, y: to.y - o.y, z: to.z - o.z }, n = Math.hypot(d.x, d.y, d.z); return { origin: o, dir: { x: d.x / n, y: d.y / n, z: d.z / n } }; };
const CENTRE = aimAt({ x: 0, y: 1.35, z: -6.4 });
function live(id) {
  const r = new Run(drill(id), () => 0);
  r.update(0, true); assert.equal(r.update(700, true), 'standby'); assert.equal(r.update(1900, true), 'live');
  return r;
}
/** A game with a clock and a log of everything it emits. */
function rig(settings, random = () => 0) {
  const g = new Game(settings, random), log = [], s = { g, log, now: 0, input: { ray: CENTRE, lowered: false } };
  for (const t of ['setup', 'status', 'shot', 'empty', 'reload', 'reloaded', 'clear', 'settings']) g.on(t, (d) => log.push([t, d]));
  s.run = (ms, input = {}) => { Object.assign(s.input, input); for (const end = s.now + ms; s.now < end;) { s.now += FRAME; g.update(s.now, s.input); } return s; };
  s.fire = () => { g.trigger(s.now); return s.run(FRAME); };
  s.count = (t) => log.filter((e) => e[0] === t).length;
  g.configure({});
  return s;
}
const toLive = (s) => { s.g.start(); s.run(2100, { lowered: true }); assert.equal(s.g.run.state, 'live'); return s.run(300, { lowered: false }); };

test('paper scores by zone, and touching a line gets the better score', () => {
  for (const [x, y, want] of [[0, 0, 5], [0.079, 0, 5], [0.09, 0, 3], [0.2, 0, 1], [0, 0.27, 5], [0.24, 0, 0]]) assert.equal(scoreAt({ kind: 'paper' }, x, y), want);
});
test('a bullet hits the first thing in its way', () => {
  const near = { kind: 'noshoot', x: 0, y: 1.35, z: -5 }, far = { kind: 'paper', x: 0, y: 1.35, z: -8 }, world = { targets: [far, near], backstop: 26 };
  const at = (x, y, z, extra) => resolveShot(aimAt({ x, y, z }, { y: 1.35 }), { ...world, ...extra });
  assert.deepEqual([at(0, 1.35, -8).surface, at(0, 1.35, -8).hit.points], ['noshoot', CONFIG.score.miss]);
  assert.equal(at(0, 1.35, -8, { targets: [far] }).hit.points, 5);
  const walls = [{ x: 0, z: -2, w: 4, h: 2, ports: [{ x: 0, y: 1.35, w: 0.4, h: 0.4 }] }];
  assert.equal(at(0, 1.35, -8, { targets: [far], walls }).surface, 'paper');
  assert.equal(at(1.2, 1.35, -8, { walls }).surface, 'wall');
  assert.equal(at(0, 0, -3, {}).surface, 'ground');
  assert.equal(resolveShot({ origin: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: 1 } }, world).hit, null);
});
test('a fallen plate cannot be hit again', () => {
  const targets = drill('plates').targets.map((t) => ({ ...t, z: -7 })), ray = aimAt(targets[1]);
  assert.equal(resolveShot(ray, { targets, backstop: 26 }).hit.target, 1);
  assert.equal(resolveShot(ray, { targets, backstop: 26, down: new Set([1]) }).hit, null);
});
test('wall pieces and ports add up to the whole wall', () => {
  for (const w of CONFIG.drills.flatMap((d) => d.walls ?? [])) {
    const area = (list) => list.reduce((n, r) => n + r.w * r.h, 0);
    assert.ok(Math.abs(area(solids(w)) + area(w.ports ?? []) - w.w * w.h) < 1e-9);
  }
});
test('moving targets are hit where they are drawn', () => {
  for (const t of drill('movers').targets.filter((t) => t.motion)) for (let now = 0; now < 6000; now += 370) {
    const p = place(t, now), { hit } = resolveShot(aimAt({ ...p, z: t.z }), { targets: [t], backstop: 26, now });
    assert.ok(Math.hypot(hit.x, hit.y) < 1e-6);
  }
});
test('every stage target can be hit from inside the fault lines, and each wall makes you move', () => {
  for (const d of CONFIG.drills.filter((d) => d.stage)) {
    const seen = (x, z) => d.targets.map((t, i) => [1.0, 1.6].some((y) => [0, 0.3, 0.6].some((k) => { const now = (t.motion?.period ?? 0) * k; return resolveShot(aimAt({ ...place(t, now), z: t.z }, { x, y, z }), { targets: d.targets, walls: d.walls, backstop: 26, now }).hit?.target === i; })));
    const found = new Set();
    for (let x = d.area.x[0]; x <= d.area.x[1]; x += 0.2) for (let z = d.area.z[0]; z <= d.area.z[1]; z += 0.3) seen(x, z).forEach((ok, i) => ok && found.add(i));
    d.targets.forEach((t, i) => assert.ok(found.has(i), `${d.id} target ${i} is never visible`));
    if (['corners', 'ports', 'corridor'].includes(d.id)) assert.ok(seen(0, 0).filter(Boolean).length < d.targets.filter((t) => t.kind !== 'noshoot').length, `${d.id} can be shot without moving`);
  }
});
test('angled walls stop bullets that cross them, and only those', () => {
  const targets = [{ kind: 'paper', x: 2, y: 1.35, z: -4 }], shoot = (w, x) => resolveShot(aimAt(targets[0], { x, y: 1.35 }), { targets, walls: [{ x: 0, z: -2, w: 3, h: 2, ...w }], backstop: 26 }).surface;
  assert.equal(shoot({ turn: 90 }, -2), 'wall'); assert.equal(shoot({ turn: 90 }, 1), 'paper');
  assert.equal(shoot({ turn: 90, ports: [{ x: 0, y: 1.35, w: 0.5, h: 0.5 }] }, -2), 'paper');
});
test('octagons score nothing past their cut corners, and poppers fall to a hit on the head or body', () => {
  const o = { kind: 'paper', shape: 'octagon' }, p = { kind: 'plate', popper: true };
  assert.deepEqual([scoreAt(o, 0, 0), scoreAt(o, 0.21, 0), scoreAt(o, 0.21, 0.27)], [5, 1, 0]);
  assert.deepEqual([scoreAt(p, 0, 0.09), scoreAt(p, 0, -0.5), scoreAt(p, 0.09, -0.4), scoreAt(p, 0, -0.7)], [5, 5, 0, 0]);
});
test('the thumbstick cannot push you through a wall inside a stage', () => {
  const { area, walls } = drill('corridor'), p = new Player(); p.x = 1; p.z = -4;
  for (let i = 0; i < 400; i++) { p.update(1 / 90, { x: -1, y: 0 }, 0, { x: p.x, z: p.z }, area, walls); assert.ok(!blocked(walls, p.x, p.z)); }
  assert.ok(p.x > 0.2);
});
test('a stage ends when every target has its hits, and counts no-shoots and fault lines', () => {
  const r = live('ports'), { targets } = drill('ports'); let t = 2000;
  targets.forEach((x, i) => { for (let n = 0; n < (x.kind === 'paper' ? 2 : 1); n++) r.shot(t += 200, hit(i, x.kind === 'noshoot' ? CONFIG.score.miss : 5), i === 0 && n === 0); });
  const s = r.result(); assert.equal(r.state, 'done'); assert.equal(s.misses, 0); assert.equal(s.penalties, 2);
  assert.equal(s.points, targets.reduce((n, x) => n + (x.kind === 'paper' ? 10 : x.kind === 'plate' ? 5 : 0), 0) - 20);
});
test('a stage only starts from the start box', () => {
  const s = rig({ drill: 'corners', venue: 'outdoor' }); s.g.start();
  s.run(1500, { lowered: true, feet: { x: 2, z: 0 } }); assert.equal(s.g.run.state, 'ready'); assert.equal(s.g.note, 'Go to the start box');
  s.run(900, { feet: { x: 0.2, z: 0 } }); assert.equal(s.g.run.state, 'standby');
});
test('changing range drops a stage that is not there', () => {
  const { g } = rig({ drill: 'corners', venue: 'outdoor' }); g.start(); g.configure({ venue: 'indoor' });
  assert.equal(g.settings.drill, 'practice'); assert.equal(g.mode, 'idle'); assert.equal(g.run, null);
});
test('the thumbstick stops at the fault line, moves the way you face, and lets a stray player back in', () => {
  const p = new Player(), area = { x: [-1, 1], z: [-1, 1] }, go = (stick, yaw) => { for (let i = 0; i < 300; i++) p.update(1 / 90, stick, yaw, { x: p.x, z: p.z }, area); };
  go({ x: 0, y: -1 }, 0); assert.ok(Math.abs(p.z + 1) < 1e-9 && Math.abs(p.x) < 1e-9);
  go({ x: 0, y: -1 }, Math.PI / 2); assert.ok(Math.abs(p.x + 1) < 1e-9);
  p.home(); assert.deepEqual([p.x, p.z], [0, 0]);
  assert.equal(limit(2, 0.1, [-1, 1]), 0); assert.ok(Math.abs(limit(2, -0.1, [-1, 1]) + 0.1) < 1e-9);
});
test('each headset gets the right quality, and unknown ones get the safe choice', () => {
  const q = (n) => `Mozilla/5.0 (X11; Linux x86_64; ${n}) AppleWebKit/537.36 OculusBrowser/38.0 Chrome/136 VR Safari/537.36`;
  assert.deepEqual(['Quest 2', 'Quest 3', 'Quest 3S', 'Quest Pro', 'Quest'].map((n) => pickTier(q(n))), ['low', 'high', 'mid', 'low', 'low']);
  assert.equal(pickTier('X11 OculusBrowser/40', 'Adreno (TM) 740'), 'high'); assert.equal(pickTier('X11 OculusBrowser/40', 'Adreno (TM) 650'), 'low'); assert.equal(pickTier('X11 OculusBrowser/40'), 'low');
  assert.equal(pickTier('Mozilla/5.0 (Windows NT 10.0)'), 'ultra');
});
test('quality drops only when frames stay late, one step at a time, and stops at the lowest', () => {
  const feed = (g, ms, n) => { let drops = 0; for (let i = 0; i < n; i++) if (g.frame(ms, 72)) drops++; return drops; };
  assert.equal(feed(new Governor(), 13.9, 5000), 0); assert.equal(feed(new Governor(), 5000, 5000), 0);
  const g = new Governor(); assert.equal(feed(g, 28, 240), 1); assert.equal(feed(g, 28, 5000), CONFIG.governor.steps - 1);
  const all = [0, 1, 2, 3].map((n) => liveQuality(CONFIG.quality.low, n)); assert.ok(all.every((q, i) => q.foveation <= 1 && (!i || q.scenery <= all[i - 1].scenery)));
});
test('frame rate is reported, and a slow headset is remembered for the next visit', () => {
  const g = new Governor(); for (let i = 0; i < 240; i++) g.frame(1000 / 72, 72); assert.deepEqual([g.fps, g.lowest, g.step], [72, 72, 0]);
  for (let i = 0; i < 1200; i++) g.frame(1000 / 36, 72); assert.equal(g.fps, 36); assert.equal(g.step, CONFIG.governor.steps);
  g.reset(); assert.equal(g.fps, 0); assert.ok(liveQuality(CONFIG.quality.low, g.step).scale < CONFIG.quality.low.scale);
});
test('the shadow shortcut still matches the bundled three.js', async () => {
  const { ShaderChunk } = await import('../dry-fire/vendor/three.min.js'), chunk = { shadowmap_pars_fragment: ShaderChunk.shadowmap_pars_fragment }, lookups = () => chunk.shadowmap_pars_fragment.match(/texture\( shadowMap, vec3/g)?.length ?? 0;
  assert.ok(lookups() >= 5); assert.ok(simpleShadows(chunk)); assert.equal(lookups(), 0);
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
  for (let ms = -5000; ms <= 700; ms += 10) t.add(ms, { x: 0, y: Math.sin(ms > 400 && ms <= 500 ? -(ms - 400) / 2000 : 0), z: -1 });
  const m = pullMovement(t.around(500));
  assert.equal(m.direction, 'down'); assert.ok(Math.abs(m.size - 0.05) < 1e-9);
});
test('damaged saved settings fall back to defaults', () => {
  for (const bad of [null, 'x', { drill: 'gone', yards: 8, sight: 1, align: { right: [NaN, 0, 0, 1], left: [0, 0, 0, 0] }, best: { a: 'x' } }]) {
    assert.deepEqual(cleanSettings(bad), { ...CONFIG.defaults, align: {}, offset: {}, trigger: {}, best: {} });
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
  for (const t of s.g.targets) { s.run(200, { ray: aimAt(t) }); s.fire(); }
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
  s.run(200, { tracked: false, ray: null }); s.run(50, { tracked: true, ray: CENTRE }); assert.equal(s.g.run.state, 'live');
  s.run(600, { tracked: false, ray: null }); assert.equal(s.g.mode, 'idle'); assert.equal(s.g.run, null);
});
test('a buffered shot does not carry over a restart, and stop leaves aligning', () => {
  const s = toLive(rig({ drill: 'bill' })); s.fire(); s.g.trigger(s.now); s.g.start(); s.run(300);
  assert.equal(s.g.rounds, CONFIG.gun.magazine);
  s.g.align(); s.fire(); assert.equal(s.count('shot'), 1);
  s.g.stop(); assert.equal(s.g.mode, 'idle');
});
const learnFrom = (...values) => { const l = new TriggerLearner(); for (const v of values) l.push(v); return l; };
test('setup learns a trigger that only moves part of the way, and ignores the pull it started on', () => {
  const pull = [0.1, 0.25, 0.4, 0.42, 0.3, 0.12], l = learnFrom(0.42, 0.3, 0.12, ...pull, ...pull, 0.1, 0.3, 0.12, 0.1);
  assert.deepEqual(l.result, { rest: 0.1, peak: 0.42, at: FACTORY.at });
  const { fire, reset } = levels(l.result); assert.ok(fire > 0.1 && fire < 0.42 && reset > 0.1 && reset < fire);
  const held = learnFrom(0, 0.4, 0.8, 0.4, 0.4, 0.8, 0.4, 0.4, 0.8, 0.4).result; assert.equal(held.rest, 0.4); // a false zero at the start
  assert.equal(learnFrom(0, 0.05, 0, 0.08, 0, 0.1, 0).pulls, 0); assert.equal(learnFrom(0, 1, 1, 0, 1, 0).result, null);
});
test('gun setup goes trigger, aim, fit, ignores steps out of order, and saves every change', () => {
  const s = rig(), { g } = s, q = [0, 1, 0, 0], t = { rest: 0.1, peak: 0.5, at: 0.55 };
  g.aligned('right', q); g.learned('right', t); assert.deepEqual([g.settings.align, g.settings.trigger], [{}, {}]);
  g.align(); g.aligned('right', q); assert.equal(g.step, 'trigger'); g.learned('right', t); assert.equal(g.step, 'aim'); g.aligned('right', q); assert.equal(g.step, 'fit');
  for (let i = 0; i < 50; i++) { g.nudge('right', 1, 0.01); g.weight('right', 0.05); }
  assert.equal(g.settings.offset.right[1], CONFIG.input.offsetMax); assert.equal(g.settings.trigger.right.at, CONFIG.input.trigger.range[1]);
  const saved = s.count('settings'); g.stop(); assert.equal(s.count('settings'), saved + 1);
  assert.deepEqual(cleanSettings(JSON.parse(JSON.stringify(g.settings))), g.settings);
  g.align(); g.forgetFit('right'); assert.deepEqual([g.settings.align, g.settings.offset, g.settings.trigger, g.step], [{}, {}, {}, 'trigger']);
});
test('gun setup cannot interrupt a timed run', () => { const s = toLive(rig({ drill: 'draw' })); s.g.align(); assert.equal(s.g.mode, 'playing'); });
test('damaged gun setups are dropped', () => {
  for (const [offset, trigger] of [[[0, 0, 9], { rest: 0, peak: 0.1, at: 0.5 }], [[0, NaN, 0], { rest: 0, peak: 1, at: 2 }], ['x', null], [[1, 2], { rest: -1, peak: 1, at: 0.5 }]]) {
    const c = cleanSettings({ offset: { right: offset }, trigger: { right: trigger } }); assert.deepEqual([c.offset, c.trigger], [{}, {}]);
  }
});
test('simulation: 500 sessions of random input never reach a broken state', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, seen = new Set();
  for (let n = 0; n < 500; n++) {
    const s = rig({ drill: CONFIG.drills[n % 10].id, yards: CONFIG.yards[n % 6], venue: n % 10 > 4 || n % 3 ? 'outdoor' : 'indoor' }, rnd), { g } = s;
    s.g.start();
    for (let i = 0; i < 60; i++) {
      const r = rnd();
      if (r < 0.03) g.start(); else if (r < 0.05) g.stop(); else if (r < 0.06) g.align(); else if (r < 0.07) g.clear();
      else if (r < 0.09) g.configure({ drill: CONFIG.drills[Math.floor(rnd() * 10)].id, venue: rnd() < 0.7 ? 'outdoor' : 'indoor' }); else if (r < 0.12) g.reload(s.now);
      else if (r < 0.7 && (g.run?.state !== 'standby' || r < 0.13)) g.trigger(s.now);
      const lowered = g.run?.state === 'live' ? false : rnd() < 0.97, t = g.targets[Math.floor(rnd() * g.targets.length)];
      s.run(rnd() * 400, { lowered, tracked: rnd() > 0.02, feet: { x: (rnd() - 0.5) * (g.run?.state === 'live' ? 6 : 1), z: 0 }, ray: rnd() < 0.05 ? null : aimAt({ x: t.x + (rnd() - 0.5) * 0.3, y: t.y + (rnd() - 0.5) * 0.3, z: t.z }, { x: (rnd() - 0.5) * 5 }) });
      assert.ok(g.rounds >= 0 && g.rounds <= CONFIG.gun.magazine);
      assert.ok(g.mode !== 'playing' || g.run); assert.ok(g.note);
      if (g.run) { const q = g.run.result(); assert.ok(Object.values(q).flat().every(Number.isFinite)); assert.ok(q.splits.every((x) => x > 0)); seen.add(g.run.state); }
    }
  }
  assert.deepEqual([...seen].sort(), ['done', 'false', 'live', 'ready', 'standby']);
});
