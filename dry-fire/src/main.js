// Connects the parts. Game rules are in game.js, tuning is in config.js, and each part below only reacts to events.
import { ACESFilmicToneMapping, CircleGeometry, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderChunk, Vector3, WebGLRenderer } from 'three';
import { CONFIG } from './config.js';
import { detail } from './draw.js';
import { Effects } from './effects.js';
import { Game } from './game.js';
import { Gun } from './gun.js';
import { Input } from './input.js';
import { Menu, Results, Sign } from './panels.js';
import { Player } from './player.js';
import { Props } from './props.js';
import { Governor, gpuName, live, pickTier, simpleShadows } from './quality.js';
import * as sound from './sound.js';
import { Targets } from './targets.js';
import { FACTORY } from './trigger.js';
import { Venues } from './venues.js';

const KEY = 'dry-fire-v1', R = CONFIG.render, C = CONFIG.input, H = CONFIG.haptics, M = CONFIG.move;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage is full or blocked */ } };

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }), { xr } = renderer;
const game = new Game(load()), detected = pickTier(navigator.userAgent, gpuName(renderer.getContext()));
const tierId = () => (game.settings.quality === 'auto' ? detected : game.settings.quality), tier = CONFIG.quality[tierId()], governor = new Governor(); // sizes are fixed at load
if (tier.simple) simpleShadows(ShaderChunk);
Object.assign(detail, { panels: tier.panels, texture: tier.texture, anisotropy: Math.min(tier.anisotropy, renderer.capabilities.getMaxAnisotropy()) });
renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = true;
renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = R.exposure;
xr.enabled = true; xr.setReferenceSpaceType('local-floor');
document.body.prepend(renderer.domElement);
const scene = new Scene(), camera = new PerspectiveCamera(60, 1, 0.03, 260), eye = new Vector3();
camera.position.set(0, M.eye, 0);
const venues = new Venues(scene, renderer, tier), props = new Props(), player = new Player();

const gun = new Gun(), targets = new Targets(), effects = new Effects(gun);
const input = new Input(xr, camera, renderer.domElement, game.settings);
const menu = new Menu({
  configure: (c) => game.configure(c), sight: (sight) => { game.settings.sight = sight; game.emit('settings', game.settings); game.emit('change'); },
  start: () => game.start(), stop: () => game.stop(), clear: () => game.clear(), align: () => { if (xr.isPresenting) setUpGun(); else sound.wrong(); },
  nudge: (axis, by) => game.nudge(input.hand, axis, by), weight: (by) => game.weight(input.hand, by), forgetFit: () => { game.forgetFit(input.hand); input.learn(); },
  fireAt: () => (game.settings.trigger[input.hand] ?? FACTORY).at,
  quality: () => { const all = ['auto', ...Object.keys(CONFIG.quality)]; game.settings.quality = all[(all.indexOf(game.settings.quality) + 1) % all.length]; governor.step = 0; game.emit('settings', game.settings); }, // a level picked by hand starts at its full quality
  speed: () => (xr.isPresenting ? governor : {}),
  qualityName: () => (game.settings.quality === 'auto' ? `Auto (${CONFIG.quality[detected].name})` : CONFIG.quality[tierId()].name),
});
const results = new Results(), sign = new Sign(), boards = [sign, menu, results];
const dot = new Mesh(new CircleGeometry(0.04, 32), new MeshBasicMaterial({ color: 0x3aa0ff, toneMapped: false, fog: false }));
scene.add(targets, props, gun, effects, dot, ...boards);

// ---------- What each part does when something happens ----------
let now = 0, shotAt = -1;
const applyQuality = () => { const q = live(CONFIG.quality[tierId()], governor.step); xr.setFoveation(q.foveation); venues.setScenery(q.scenery); return q; };
game.on('settings', (s) => { applyQuality(); input.settings = s; gun.setSight(s.sight); save(s); menu.dirty = true; });
game.on('setup', (s) => { targets.set(s); props.set(s.drill); sign.setVenue(s.venue); sound.setEcho(CONFIG.venues[s.venue].echo); venues.show(s.venue, s.drill.stage); warm(); });
game.on('home', () => player.home());
game.on('clear', () => targets.reset());
game.on('change', () => { sign.dirty = true; if (!game.busy && game.settleAt === null && now !== shotAt) results.dirty = true; }); // never redraw the big board on the frame a shot breaks
game.on('status', ({ state, note }) => {
  if (!game.busy) menu.dirty = true;
  const fitting = game.mode === 'aligning'; dot.visible = fitting && game.step !== 'trigger'; targets.visible = props.visible = !fitting;
  menu.visible = results.visible = !(game.drill.stage && game.busy); // clear the floor for moving
  if (!game.busy) boardsTo(eye);
  if (state === 'live') sound.beep(); else if (state === 'false') sound.wrong(); else if (note === 'New best') sound.best();
});
const at = new Vector3();
game.on('shot', ({ surface, hit, x, y, z, dist, last, live, fault }) => {
  shotAt = now; sound.shot(); input.pulse(H.shot); effects.shot(gun.ray().dir); gun.fire(last);
  if (hit) targets.hit(hit, live && surface === 'plate');
  if (surface !== 'sky') effects.impact(at.set(x, y, z + 0.02), surface);
  sound.impact(surface, dist); if (fault || surface === 'noshoot') sound.wrong();
});
game.on('empty', () => { sound.click(); input.pulse(H.empty); });
game.on('reload', ({ ms }) => { gun.reload(ms); sound.reload(ms); input.pulse(H.reload); });
game.on('reloaded', () => { if (gun.slide.position.z > 0.01) sound.slide(); gun.unlock(); });

/** Get everything that is hidden ready now, so the first shot on a new range does not stutter. */
function warm() {
  const hidden = []; scene.traverse((o) => { if (!o.visible) hidden.push(o); });
  for (const o of hidden) o.visible = true;
  renderer.compile(scene, camera); for (const o of hidden) o.visible = false;
}
function boardsTo(p) { const spot = game.drill.stage ? p : { x: 0, z: 0 }; menu.placeBy(spot); results.placeBy(spot); }

let pointed = null;
input.on('reload', () => game.reload(now));
input.on('trigger', () => {
  if (pointed !== null) { if (pointed) { sound.press(); input.pulse(H.ui); pointed.act(); } return; }
  if (game.mode !== 'aligning') return game.trigger(now);
  const q = input.alignTo(dot.position, gun.sightHeight); if (q) { game.aligned(input.hand, q); sound.press(); input.pulse(H.reload); }
});
function setUpGun() { game.align(); if (game.mode === 'aligning') input.learn(); }
input.on('setup', () => { sound.press(); setUpGun(); });
input.on('swap', () => { if (game.mode === 'aligning') setUpGun(); });
input.on('pull', ({ n }) => { sound.click(); input.pulse(H.ui); game.pulled(n); });
input.on('learned', ({ trigger }) => { sound.press(); input.pulse(H.reload); game.learned(input.hand, trigger); });

// ---------- Every frame ----------
let base = null, eyeHeight = M.eye; // base: the headset's own floor space, before any thumbstick movement
function move(dt, vr) {
  const { x, z } = player, e = (vr ? xr.getCamera() : camera).matrixWorld.elements, moved = player.update(dt, input.stick, Math.atan2(e[8], e[10]), eye, game.mode === 'aligning' ? null : game.drill.area, game.drill.walls);
  if (moved) input.shift(player.x - x, player.z - z);
  if (vr) { if (base && (base.x !== player.x || base.z !== player.z)) { base.x = player.x; base.z = player.z; xr.setReferenceSpace(base.space.getOffsetReferenceSpace(new XRRigidTransform({ x: -player.x, y: 0, z: -player.z }))); } }
  else { eyeHeight = MathUtils.damp(eyeHeight, input.crouch ? M.crouch : M.eye, M.crouchSpeed, dt); camera.position.set(player.x, eyeHeight, player.z); camera.updateMatrixWorld(); }
}
const view = { sightHeight: 0, canSwap: true, tuning: false }, frame = { ray: null, feet: eye, lowered: false, tracked: true, auto: true };
renderer.setAnimationLoop((time) => {
  const ms = time - now, dt = Math.min(0.05, Math.max(0, ms) / 1000), vr = xr.isPresenting; now = time;
  if (vr && governor.frame(ms, hz)) setRate(applyQuality().hz);
  eye.copy(vr ? xr.getCamera().position : camera.position);
  view.sightHeight = gun.sightHeight; view.canSwap = !game.busy; view.tuning = game.mode === 'aligning' && game.step;
  input.update(dt, view); move(dt, vr);
  if (!game.busy && game.drill.stage && Math.hypot(eye.x - (menu.position.x - menu.home.x), eye.z - (menu.position.z - menu.home.z)) > M.boardReach) boardsTo(eye);
  const blind = game.mode === 'aligning' && game.step !== 'fit'; // not lined up yet, so don't show the gun or let it press anything
  gun.visible = input.tracked && !blind; gun.position.copy(input.position); gun.quaternion.copy(input.quaternion);
  const ray = gun.ray(), { origin, dir } = ray;
  pointed = null;
  if (input.tracked && !game.busy && !blind && intro.hidden) pointed = menu.aim(origin, dir); else menu.cursor.visible = false;
  if (menu.setHover(pointed)) { sound.hover(); input.pulse(H.ui); }
  if (dot.visible) dot.position.set(eye.x, eye.y, eye.z - 6);
  frame.tracked = input.tracked; frame.auto = !vr;
  frame.ray = input.tracked ? ray : null;
  frame.lowered = vr && input.tracked && gun.position.y < eye.y - C.holsterDrop && dir.y < C.holsterTilt;
  game.update(now, frame);
  gun.update(dt, input.pull); venues.update(now, eye); targets.update(dt, now); effects.update(dt, eye);
  for (const b of boards) if (b.dirty) { b.render(game); break; }
  renderer.render(scene, camera);
});

// ---------- The page ----------
const $ = (id) => document.getElementById(id), intro = $('intro'), vrButton = $('vr');
function resize() {
  if (xr.isPresenting) return;
  camera.quaternion.identity(); camera.aspect = innerWidth / innerHeight;
  camera.fov = 2 * MathUtils.radToDeg(Math.atan(Math.tan(MathUtils.degToRad(R.fov / 2)) / Math.max(1, camera.aspect))); camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(tier.pixelRatio, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize); resize();
let hz = 72;
function setRate(max) { // the fastest rate the headset offers that this quality can hold
  const session = xr.getSession(), rate = Math.max(0, ...[...(session?.supportedFrameRates ?? [])].filter((r) => r <= max));
  if (rate) { hz = rate; session.updateTargetFrameRate(rate).catch(() => { hz = session.frameRate ?? 72; }); }
}
$('screen').onclick = () => { sound.unlock(); input.reset(); intro.hidden = true; };
async function enterVR(setup) {
  sound.unlock(); $('error').textContent = '';
  try {
    xr.setFramebufferScaleFactor(live(CONFIG.quality[tierId()], governor.step).scale);
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    session.addEventListener('visibilitychange', () => { if (session.visibilityState !== 'visible' && game.busy) game.stop('Paused'); });
    session.addEventListener('end', () => { game.stop(); player.home(); base = null; input.reset(); intro.hidden = false; setTimeout(resize); });
    input.reset(); player.home(); await xr.setSession(session); base = { space: xr.getReferenceSpace(), x: 0, z: 0 };
    governor.reset(); setRate(applyQuality().hz); intro.hidden = true;
    if (setup || !game.settings.align[input.hand]) setUpGun();
  } catch (e) { $('error').textContent = `VR could not start: ${e.message}`; }
}
vrButton.onclick = () => enterVR(false); $('fit').onclick = () => enterVR(true);
game.configure({});
// Build the other ranges while the start page is showing, one at a time, so changing range in VR does not freeze the view.
(function prepareNext() {
  if (intro.hidden || xr.isPresenting) { setTimeout(prepareNext, R.prepareGap * 4); return; }
  if (Object.keys(CONFIG.venues).some((id) => venues.prepare(id))) setTimeout(prepareNext, R.prepareGap);
})();
globalThis.dryFire = { player, venues, governor, tier: tierId(), eye, sign, game, gun, input, menu, camera, targets, renderer };

const ready = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
vrButton.disabled = !ready; $('fit').hidden = !ready;
vrButton.textContent = ready ? 'Enter VR' : isSecureContext ? 'No VR headset found' : 'VR needs an https:// address';
