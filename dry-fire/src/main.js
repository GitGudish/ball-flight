import * as THREE from 'three';
import { DRILLS, YARD, Run, Trace, crossing, hitTest, pullMovement } from './rules.js';
import { Gun } from './gun.js';
import { Panel, Targets, buildRange } from './world.js';
import * as sound from './sound.js';

const MAG = 15, DISTANCES = [3, 5, 7, 10, 15, 25], FIRE = 0.55, RESET = 0.35;
const KEY = 'dry-fire-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const settings = { drill: 'practice', yards: 7, sight: 'irons', align: {}, best: {}, ...saved };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage is full or blocked */ } };

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(1.2); // sharper sights
document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.02, 60);
camera.position.set(0, 1.65, 0);
buildRange(scene);
const targets = new Targets(), gun = new Gun(), menu = new Panel(-1.35), results = new Panel(1.35);
scene.add(targets, gun, menu, results);
const spot = new THREE.Mesh(new THREE.CircleGeometry(0.04, 32), new THREE.MeshBasicMaterial({ color: 0x3aa0ff }));
spot.visible = false; scene.add(spot);

let run = null, playing = false, aligning = false, rounds = MAG, restAt = 0;
let shots = 0, practicePoints = 0, lastShot = null, pendingTrace = null, note = '';
const trace = new Trace(), caster = new THREE.Raycaster();
const drill = () => DRILLS.find((d) => d.id === settings.drill) ?? DRILLS[0];
const dist = () => settings.yards * YARD;

// ---------- Panels ----------
function drawMenu() {
  menu.begin(aligning ? 'Align your grip' : 'Range');
  if (aligning) {
    ['1. Hold the controller like a pistol.', '2. Close your eyes and point at the blue dot.', '3. Pull the trigger. The gun lines up with you.', '',
      'Fine tune with the thumbstick until the', 'sights sit level on the dot.'].forEach((s, i) => menu.text(s, 48, 180 + i * 58, 40));
    menu.button('Reset', 48, 860, 440, 110, () => { settings.align[hand] = null; save(); });
    menu.button('Done', 536, 860, 440, 110, () => { aligning = false; spot.visible = false; targets.visible = true; save(); drawMenu(); }, true);
    return menu.done();
  }
  DRILLS.forEach((d, i) => menu.button(d.name, 48, 130 + i * 98, 928, 84, () => choose({ drill: d.id }), d === drill()));
  const step = (n) => () => choose({ yards: DISTANCES[THREE.MathUtils.clamp(DISTANCES.indexOf(settings.yards) + n, 0, DISTANCES.length - 1)] });
  menu.button('Closer', 48, 640, 270, 84, step(-1));
  menu.text(`${settings.yards} yards`, 512, 697, 46, '#ffffff', true, 'center');
  menu.button('Farther', 706, 640, 270, 84, step(1));
  menu.button(settings.sight === 'dot' ? 'Sight: red dot' : 'Sight: irons', 48, 740, 456, 84, () => { settings.sight = settings.sight === 'dot' ? 'irons' : 'dot'; gun.setSight(settings.sight); save(); drawMenu(); });
  menu.button('Align grip', 520, 740, 456, 84, () => { stop(); aligning = true; spot.visible = true; targets.visible = false; drawMenu(); });
  if (drill().id === 'practice') menu.button('Clear target', 48, 850, 928, 120, clearPractice, true);
  else menu.button(playing ? 'Stop' : 'Start', 48, 850, 928, 120, () => (playing ? stop() : begin()), true);
  menu.done();
}
const bestKey = () => `${settings.drill}-${settings.yards}`;
function drawResults() {
  const p = results, d = drill(), r = run?.shots.length ? run.result() : null;
  p.begin(d.name);
  p.text(d.info, 48, 145, 34);
  let y = 215;
  const row = (a, b, color = '#ffffff') => { p.text(a, 48, y, 38); p.text(b, 976, y, 42, color, true, 'right'); y += 56; };
  if (d.id === 'practice') { row('Shots', String(shots)); row('Average points', shots ? (practicePoints / shots).toFixed(1) : '–'); }
  else {
    p.text(note, 48, y, 42, '#e8b73a', true); y += 62;
    if (r) {
      row('First shot', `${r.first.toFixed(2)} s`); row('Total time', `${r.time.toFixed(2)} s`);
      if (r.splits.length) row('Average split', `${(r.splits.reduce((a, b) => a + b, 0) / r.splits.length).toFixed(2)} s`);
      row('Points', `${r.points}${r.misses ? ` (${r.misses} missed)` : ''}`, r.misses ? '#ff8a70' : '#ffffff');
      row('Score (points per second)', r.factor.toFixed(2));
    }
    const best = settings.best[bestKey()]; if (best) row('Your best', best.toFixed(2), '#8fe08a');
  }
  if (lastShot) drawTrace(p, lastShot);
  p.text(`${rounds} rounds left. Squeeze the grip button to reload.`, 48, 995, 30);
  p.done();
}
function drawTrace(p, { path, pull }) {
  const g = p.g, cx = 790, cy = 790, R = 150, end = path.filter((q) => q.t <= 0).at(-1);
  if (!end) return;
  // The circle always spans the same angle, so a steady hold looks steady at every distance.
  const span = 0.012 * dist(), k = R / span;
  g.save(); g.fillStyle = '#0e1114'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill(); g.clip(); g.lineWidth = 5; g.lineCap = 'round';
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    g.strokeStyle = b.t > 0 ? '#6fb6ff' : b.t > -100 ? '#ff7a50' : '#7fd67a';
    g.beginPath(); g.moveTo(cx + (a.x - end.x) * k, cy - (a.y - end.y) * k); g.lineTo(cx + (b.x - end.x) * k, cy - (b.y - end.y) * k); g.stroke();
  }
  g.restore(); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 8, 0, 7); g.fill();
  p.text('Aim during last shot', 48, 700, 38, '#ffffff', true);
  p.text('Before the shot', 48, 752, 32, '#7fd67a'); p.text('Last 0.1 s of the pull', 48, 796, 32, '#ff7a50'); p.text('After the shot', 48, 840, 32, '#6fb6ff');
  if (pull) {
    p.text(`Your pull moved the shot ${(pull.size / 0.0254).toFixed(1)} in`, 48, 896, 32, '#ffffff', true);
    if (pull.size > 0.0025) p.text(pull.direction, 48, 936, 32, '#ffffff', true);
  }
}

// ---------- Playing ----------
function choose(change) {
  stop(); Object.assign(settings, change); save();
  targets.set(drill().targets, dist()); lastShot = pendingTrace = run = null; note = 'Press Start'; shots = practicePoints = 0; rounds = MAG;
  drawMenu(); drawResults();
}
function clearPractice() { targets.reset(); shots = practicePoints = 0; lastShot = pendingTrace = null; drawResults(); }
function begin() { playing = true; newRun(); drawMenu(); }
function stop() { if (!playing) return; playing = false; if (run?.state !== 'done') run = null; note = 'Stopped'; drawMenu(); drawResults(); }
function newRun() {
  run = new Run(drill()); rounds = MAG;
  note = inVR() ? 'Lower the gun to your hip' : 'Get ready';
}
function finish(now) {
  restAt = now + 1500;
  if (run.state === 'false') { sound.wrong(); note = 'Too early. Wait for the beep.'; }
  else {
    const f = run.result().factor, old = settings.best[bestKey()] ?? 0;
    note = f > old ? 'New best!' : 'Lower the gun to go again';
    if (f > old) { settings.best[bestKey()] = f; save(); }
  }
}
function step(now, lowered) {
  if (!playing) return;
  if (run.state === 'done' || run.state === 'false') {
    if (now > restAt && (lowered || !inVR())) { const last = run; newRun(); if (!inVR() && last.state === 'done') { playing = false; run = last; note = 'Press Start to go again'; drawMenu(); } drawResults(); }
    return;
  }
  const change = run.update(now, lowered || !inVR());
  if (!change) return;
  if (change === 'standby') { targets.reset(); lastShot = null; note = 'Stand by'; }
  if (change === 'live') { sound.beep(); note = 'Go!'; }
  if (change === 'done' || change === 'false') finish(now);
  drawResults();
}
function pullTrigger(now, pointed) {
  if (pointed && run?.state !== 'live' && run?.state !== 'standby') { if (pointed.button) { sound.click(); pointed.button.act(); } return; }
  if (aligning) return align();
  if (!rounds) return sound.click();
  rounds--; sound.shot(); gun.fire(now); buzz(0.9, 60);
  const { origin, dir } = gun.ray(), hit = hitTest(crossing(origin, dir, dist()), drill().targets, run?.down);
  if (hit) {
    if (drill().targets[hit.target].kind === 'plate') { sound.ding(dist()); if (run?.state === 'live') targets.items[hit.target].down = true; }
    else targets.hole(hit);
  }
  if (drill().id === 'practice') { shots++; practicePoints += hit?.points ?? 0; }
  else if (playing && run.shot(now, hit)) finish(now);
  if (drill().id === 'practice' || run?.shots.length) pendingTrace = now;
  drawResults();
}

// ---------- Gun position ----------
const hands = [0, 1].map((i) => {
  const h = { ray: renderer.xr.getController(i), grip: renderer.xr.getControllerGrip(i), source: null };
  h.ray.addEventListener('connected', (e) => { h.source = e.data; });
  h.ray.addEventListener('disconnected', () => { h.source = null; });
  scene.add(h.ray, h.grip); return h;
});
let hand = 'right', wasPulled = false, wasSqueezed = false;
const inVR = () => renderer.xr.isPresenting;
const active = () => hands.find((h) => h.source?.gamepad && h.source.handedness === hand);
function buzz(strength, ms) {
  const pad = active()?.source.gamepad;
  try { pad?.hapticActuators?.[0]?.pulse(strength, ms); } catch { /* no vibration on this device */ }
}
function align() {
  const h = active(); if (!h) return;
  const look = new THREE.Matrix4().lookAt(gun.localToWorld(new THREE.Vector3(0, gun.sightHeight, 0)), spot.position, new THREE.Vector3(0, 1, 0));
  settings.align[hand] = h.ray.quaternion.clone().invert().multiply(new THREE.Quaternion().setFromRotationMatrix(look)).toArray();
  buzz(0.5, 40); sound.click(); save();
}
const mouse = { x: 0, y: 0, down: false }, WORLD_UP = new THREE.Vector3(0, 1, 0);
function placeGun(dt) {
  if (inVR()) {
    if (!run || run.state === 'done') for (const h of hands) if (h.source?.gamepad && h.source.handedness !== hand && h.source.gamepad.buttons[0]?.value > FIRE) { hand = h.source.handedness; wasPulled = true; }
    const h = active(); gun.visible = !!h && h.ray.visible;
    if (!gun.visible) return { pull: 0, squeeze: 0 };
    const pad = h.source.gamepad, turn = settings.align[hand];
    if (aligning) {
      const [x, y] = [pad.axes[2] ?? 0, pad.axes[3] ?? 0].map((v) => (Math.abs(v) > 0.2 ? v : 0));
      if (x || y) {
        const q = new THREE.Quaternion().fromArray(turn ?? [0, 0, 0, 1]);
        q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-y * dt * 0.08, -x * dt * 0.08, 0))); settings.align[hand] = q.toArray();
      }
    }
    gun.position.copy(h.grip.position); gun.quaternion.copy(h.ray.quaternion);
    if (settings.align[hand]) gun.quaternion.multiply(new THREE.Quaternion().fromArray(settings.align[hand]));
    return { pull: pad.buttons[0]?.value ?? 0, squeeze: pad.buttons[1]?.value ?? 0 };
  }
  // On a normal screen, the gun sits in front of the eye with its sights on the mouse pointer.
  gun.visible = true;
  const dir = new THREE.Vector3(mouse.x, mouse.y, 0.5).unproject(camera).sub(camera.position).normalize();
  gun.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, WORLD_UP));
  gun.position.copy(camera.position).addScaledVector(dir, 0.6).sub(new THREE.Vector3(0, gun.sightHeight, 0).applyQuaternion(gun.quaternion));
  return { pull: mouse.down ? 1 : 0, squeeze: 0 };
}
function reload() { if (rounds < MAG) { rounds = MAG; sound.click(); buzz(0.4, 40); drawResults(); } }

let before = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - before) / 1000); before = now;
  const eye = inVR() ? renderer.xr.getCamera().position : camera.position;
  const { pull, squeeze } = placeGun(dt), { origin, dir } = gun.ray();
  if (aligning) spot.position.set(0, eye.y, -7);
  // Lowered means at hip height and pointing at the floor.
  const lowered = inVR() && gun.visible && gun.position.y < eye.y - 0.4 && dir.y < -0.5;
  caster.set(origin, dir);
  const onMenu = gun.visible && menu.aim(caster);
  trace.add(now, gun.visible ? crossing(origin, dir, dist()) : null);
  step(now, lowered);
  const pulled = pull > (wasPulled ? RESET : FIRE);
  if (pulled && !wasPulled && gun.visible) pullTrigger(now, onMenu);
  wasPulled = pulled;
  if (squeeze > 0.7 && !wasSqueezed) reload();
  wasSqueezed = squeeze > 0.7;
  if (pendingTrace && now > pendingTrace + 160) {
    const path = trace.around(pendingTrace); lastShot = { path, pull: pullMovement(path) }; pendingTrace = null; drawResults();
  }
  gun.animate(now, pull); targets.animate(dt);
  renderer.render(scene, camera);
});

// ---------- Page ----------
const $ = (id) => document.getElementById(id), intro = $('intro');
function resize() {
  if (inVR()) return;
  camera.aspect = innerWidth / innerHeight; camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(0.87) / Math.max(1, camera.aspect)));
  camera.updateProjectionMatrix(); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize); resize();
const point = (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = 1 - (e.clientY / innerHeight) * 2; };
addEventListener('pointermove', point);
renderer.domElement.addEventListener('pointerdown', (e) => { point(e); mouse.down = true; });
addEventListener('pointerup', () => { mouse.down = false; });
addEventListener('keydown', (e) => { if (e.key === 'r') reload(); });
$('screen').onclick = () => { sound.unlock(); intro.hidden = true; };
const vr = $('vr');
if (await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false)) { vr.disabled = false; vr.textContent = 'Enter VR'; }
else vr.textContent = window.isSecureContext ? 'No VR headset found' : 'VR needs an https:// address';
vr.onclick = async () => {
  sound.unlock();
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    session.addEventListener('end', () => { stop(); intro.hidden = false; camera.position.set(0, 1.65, 0); camera.quaternion.identity(); setTimeout(resize); });
    await renderer.xr.setSession(session); renderer.xr.setFoveation(0); intro.hidden = true;
    const fast = Math.max(0, ...[...(session.supportedFrameRates ?? [])].filter((r) => r <= 90));
    if (fast) session.updateTargetFrameRate(fast).catch(() => {});
  } catch (e) { $('error').textContent = `VR could not start: ${e.message}`; }
};
gun.setSight(settings.sight);
choose({});
globalThis.dryFire = { settings, gun, targets, menu, camera, get run() { return run; }, get note() { return note; }, get rounds() { return rounds; }, get lastShot() { return lastShot; }, get shots() { return shots; }, get points() { return practicePoints; } };
