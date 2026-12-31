// Connects the parts. Game rules are in game.js, tuning is in config.js, and each part below only reacts to events.
import { ACESFilmicToneMapping, CircleGeometry, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { CONFIG } from './config.js';
import { Effects } from './effects.js';
import { Game } from './game.js';
import { Gun } from './gun.js';
import { Input } from './input.js';
import { Menu, Results, Sign } from './panels.js';
import { buildRange } from './range.js';
import { crossing } from './rules.js';
import * as sound from './sound.js';
import { Targets } from './targets.js';

const KEY = 'dry-fire-v1', R = CONFIG.render, C = CONFIG.input, H = CONFIG.haptics;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage is full or blocked */ } };

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }), { xr } = renderer;
renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = R.exposure;
xr.enabled = true; xr.setReferenceSpaceType('local-floor'); xr.setFramebufferScaleFactor(R.scale);
document.body.prepend(renderer.domElement);
const scene = new Scene(), camera = new PerspectiveCamera(60, 1, 0.03, 60), eye = new Vector3();
camera.position.set(0, 1.65, 0);
buildRange(scene, renderer);

const game = new Game(load()), gun = new Gun(), targets = new Targets(), effects = new Effects(gun);
const input = new Input(xr, camera, renderer.domElement, game.settings.align);
const menu = new Menu({
  configure: (c) => game.configure(c), sight: (sight) => { game.settings.sight = sight; game.emit('settings', game.settings); game.emit('change'); },
  start: () => game.start(), stop: () => game.stop(), clear: () => game.clear(), align: () => game.align(), resetAlign: () => game.setAlign(input.hand, undefined),
});
const results = new Results(), sign = new Sign(), boards = [sign, menu, results];
const dot = new Mesh(new CircleGeometry(0.04, 32), new MeshBasicMaterial({ color: 0x3aa0ff, toneMapped: false, fog: false }));
scene.add(targets, gun, effects, dot, ...boards);

// ---------- What each part does when something happens ----------
game.on('settings', (s) => { input.align = s.align; gun.setSight(s.sight); save(s); menu.dirty = true; });
game.on('setup', (s) => targets.set(s));
game.on('clear', () => targets.reset());
game.on('change', () => { sign.dirty = true; if (!game.busy && game.settleAt === null) results.dirty = true; }); // the big board waits until the shot is over
game.on('status', ({ state, note }) => {
  if (!game.busy) menu.dirty = true;
  dot.visible = game.mode === 'aligning'; targets.visible = !dot.visible;
  if (state === 'live') sound.beep(); else if (state === 'false') sound.wrong(); else if (note === 'New best') sound.best();
});
const at = new Vector3();
game.on('shot', ({ hit, kind, dist, last, live }) => {
  sound.shot(); input.pulse(H.shot); effects.shot(gun.ray().dir); gun.fire(last);
  if (!hit) return;
  const t = game.drill.targets[hit.target]; targets.hit(hit, live && kind === 'plate');
  effects.impact(at.set(t.x + hit.x, t.y + hit.y, 0.02 - dist), kind); sound.impact(kind, dist);
});
game.on('empty', () => { sound.click(); input.pulse(H.empty); });
game.on('reload', ({ ms }) => { sound.reload(ms); input.pulse(H.reload); });
game.on('reloaded', () => { if (gun.slide.position.z > 0.01) sound.slide(); gun.unlock(); });

let now = 0, pointed = null;
input.on('reload', () => game.reload(now));
input.on('trigger', () => {
  if (pointed !== null) { if (pointed) { sound.press(); input.pulse(H.ui); pointed.act(); } return; }
  if (game.mode !== 'aligning') return game.trigger(now);
  const q = input.alignTo(dot.position, gun.sightHeight); if (q) { game.setAlign(input.hand, q); sound.press(); input.pulse(H.reload); }
});

// ---------- Every frame ----------
const aim = {}, view = { sightHeight: 0, canSwap: true, tuning: false }, frame = { aim: null, lowered: false, tracked: true, auto: true };
renderer.setAnimationLoop((time) => {
  const dt = Math.min(0.05, Math.max(0, time - now) / 1000), vr = xr.isPresenting; now = time;
  eye.copy(vr ? xr.getCamera().position : camera.position);
  view.sightHeight = gun.sightHeight; view.canSwap = !game.busy; view.tuning = game.mode === 'aligning';
  input.update(dt, view);
  gun.visible = input.tracked; gun.position.copy(input.position); gun.quaternion.copy(input.quaternion);
  const { origin, dir } = gun.ray();
  pointed = null;
  if (input.tracked && !game.busy && intro.hidden) pointed = menu.aim(origin, dir); else menu.cursor.visible = false;
  if (menu.setHover(pointed)) { sound.hover(); input.pulse(H.ui); }
  if (dot.visible) dot.position.set(0, eye.y, -6);
  frame.tracked = input.tracked; frame.auto = !vr;
  frame.aim = input.tracked ? crossing(origin, dir, game.dist, aim) : null;
  frame.lowered = vr && input.tracked && gun.position.y < eye.y - C.holsterDrop && dir.y < C.holsterTilt;
  game.update(now, frame);
  gun.update(dt, input.pull); targets.update(dt); effects.update(dt, eye);
  for (const b of boards) if (b.dirty) { b.render(game); break; }
  renderer.render(scene, camera);
});

// ---------- The page ----------
const $ = (id) => document.getElementById(id), intro = $('intro'), vrButton = $('vr');
function resize() {
  if (xr.isPresenting) return;
  camera.position.set(0, 1.65, 0); camera.quaternion.identity(); camera.aspect = innerWidth / innerHeight;
  camera.fov = 2 * MathUtils.radToDeg(Math.atan(Math.tan(MathUtils.degToRad(R.fov / 2)) / Math.max(1, camera.aspect))); camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(R.maxPixelRatio, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize); resize();
$('screen').onclick = () => { sound.unlock(); input.reset(); intro.hidden = true; };
vrButton.onclick = async () => {
  sound.unlock(); $('error').textContent = '';
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    session.addEventListener('visibilitychange', () => { if (session.visibilityState !== 'visible' && game.busy) game.stop('Paused'); });
    session.addEventListener('end', () => { game.stop(); input.reset(); intro.hidden = false; setTimeout(resize); });
    input.reset(); await xr.setSession(session); xr.setFoveation(R.foveation); intro.hidden = true;
    const hz = Math.max(0, ...[...(session.supportedFrameRates ?? [])].filter((r) => r <= R.maxHz));
    if (hz) session.updateTargetFrameRate(hz).catch(() => {});
  } catch (e) { $('error').textContent = `VR could not start: ${e.message}`; }
};
game.configure({});
// Prepare every effect now, so the first shot does not stutter.
const hidden = []; scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
renderer.compile(scene, camera); hidden.forEach((o) => { o.visible = false; });
globalThis.dryFire = { game, gun, input, menu, camera, targets, renderer };

const ready = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
vrButton.disabled = !ready;
vrButton.textContent = ready ? 'Enter VR' : isSecureContext ? 'No VR headset found' : 'VR needs an https:// address';
