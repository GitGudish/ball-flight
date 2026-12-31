import * as L from '../vendor/leaflet.js';
import { YD, MPH, DT, clubShot, flight, matchFinish } from './physics.js';
import { distance, bearing, offset, toLocal } from './geo.js';
import { state, save, learn } from './store.js';
import { hazards, layUp, greenFrom } from './plan.js';
import { loadSlopes, slopesFor, slopeAt, putt } from './green.js';
import { start, nudgeScore, nudgePutts, toPar, called, totals } from './card.js';
import { upright } from './upright.js';
import { findCourse, findPlaces, knownPlaces, holeAt, otherTee, inside } from './course.js';
import { makeCamera, ballBox } from './camera.js';
import { track, fitPoints } from './fit.js';
import { Live, findBlobs } from './live.js';
import { toRef } from './detect.js';
import { Clip, readInfo } from './clip.js';

// Range mode: a plain yardage view, for hosts that block map images and GPS.
const RANGE = Boolean(document.querySelector('meta[name="ball-flight-mode"][content="range"]'));
const TEE = { lat: 0, lng: 0 };
const onRange = () => RANGE || Boolean(state.range); // hitting every ball from one spot
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const fmt = (m) => Math.round(state.units === 'yd' ? m / YD : m);
const unit = () => (state.units === 'yd' ? 'yd' : 'm');
const club = () => state.clubs.find((c) => c.name === state.club) || state.clubs[0];
const ll = (p) => [p.lat, p.lng];
const pt = (l) => ({ lat: l.lat, lng: l.lng });

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}
function persist() { if (!save()) toast('This phone’s storage is full, so changes aren’t being saved.'); }

// ---------- Map ----------
const map = L.map('map', { zoomControl: false, maxZoom: 21, zoomSnap: 0.125 });
const turned = upright(map, $('frame'));
// Keeps what matters clear of the buttons over the map.
const frame = (points, up, max) => turned.show(points, { up, max, pad: { top: 108, bottom: $('landed').hidden ? 84 : 52, left: innerWidth >= 900 ? 470 : 44, right: 44 } });
$('frame').append(map.attributionControl.setPrefix(false).getContainer());
let missing = 0, photo = true; // whether the satellite picture is loading; without it the course is drawn in full
if (!RANGE) L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  maxNativeZoom: 19, maxZoom: 21, crossOrigin: true, attribution: 'Imagery © Esri, Maxar · Holes © OpenStreetMap contributors',
}).on('loading', () => { missing = 0; }).on('tileerror', () => { missing++; if (missing > 3 && photo) { photo = false; drawCourse(); } })
  .on('load', () => { if (!missing && !photo) { photo = true; drawCourse(); } }).addTo(map);
if (state.view) { turned.turn(state.view.up || 0); map.setView(state.view.c, state.view.z); }
else if (!RANGE) map.setView([39.5, -98.35], 4);
else map.setView([0, 0], 16);
map.on('moveend', () => { state.view = { c: ll(map.getCenter()), z: map.getZoom(), up: turned.up }; save(); });

const pin = (cls, opts) => L.marker([0, 0], { icon: L.divIcon({ html: `<div class="${cls}"></div>`, className: 'pin', iconSize: [44, 44] }), ...opts });
const courseLayer = L.layerGroup().addTo(map);
const pastLayer = L.layerGroup().addTo(map);
const shotLayer = L.layerGroup().addTo(map);
const aimLine = L.polyline([], { color: '#fff', weight: 2, opacity: 0.95, interactive: false }).addTo(map);
const ballPin = pin('ball', { draggable: true, title: 'Ball', alt: 'Ball', zIndexOffset: 200 });
const aimPin = pin('aim', { draggable: true, title: 'Target', alt: 'Target', zIndexOffset: 100 });
const mePin = pin('me', { interactive: false });
const finishPin = pin('finish', { draggable: true, title: 'Finish', alt: 'Finish', zIndexOffset: 300 });

ballPin.on('drag', () => { state.ball = pt(ballPin.getLatLng()); drawReady(); }).on('dragend', persist);
aimPin.on('drag', () => { state.target = pt(aimPin.getLatLng()); drawReady(); }).on('dragend', persist);

if (RANGE) {
  document.body.classList.add('range');
  map.attributionControl.remove();
  map.doubleClickZoom.disable();
  state.ball = TEE;
  state.target ||= offset(TEE, 0, 0, 200 * YD);
  ballPin.options.draggable = false;
}
const rings = L.layerGroup().addTo(map);
function drawRings() {
  rings.clearLayers();
  const c = RANGE ? TEE : state.range && state.ball;
  if (!c) return;
  const u = state.units === 'yd' ? YD : 1, brg = state.target ? bearing(c, state.target) : 0;
  for (let d = 50; d <= 350; d += 50) {
    L.circle(ll(c), { radius: d * u, color: '#fff', weight: 1, opacity: 0.45, fill: false, interactive: false }).addTo(rings);
    L.marker(ll(offset(c, RANGE ? 0 : brg, -d * u * Math.sin(0.35), d * u * Math.cos(0.35))), { interactive: false, icon: L.divIcon({ className: 'yard', html: `<span>${d}</span>`, iconSize: [40, 20] }) }).addTo(rings);
  }
}
function frameRange() {
  if (!RANGE) return frame([state.ball, state.target], bearing(state.ball, state.target));
  const far = Math.max(distance(TEE, state.target), 150) * 1.15;
  frame([offset(TEE, 0, -40, 0), offset(TEE, 0, 40, far)], 0);
}
let queue = [], done = 0; // saved videos waiting to be traced
let shot = null; // the shot awaiting confirmation

map.on('click', (e) => {
  if (shot) return;
  if (!state.ball && !RANGE) state.ball = pt(e.latlng); else state.target = pt(e.latlng);
  persist(); drawReady();
});

function drawReady() {
  if (!RANGE) drawRings();
  const { ball, target } = state;
  if (ball) ballPin.setLatLng(ll(ball)).addTo(map); else ballPin.remove();
  if (target) aimPin.setLatLng(ll(target)).addTo(map); else aimPin.remove();
  aimLine.setLatLngs(ball && target ? [ll(ball), ll(target)] : []);
  const ok = Boolean(ball && target), g = ok && greenSpan(ball, target);
  $('front').hidden = $('back').hidden = !g;
  if (g) { $('front').firstChild.textContent = fmt(g[0]); $('back').firstChild.textContent = fmt(g[1]); }
  $('toTarget').textContent = ok ? fmt(distance(ball, target)) : '–';
  $('toTargetLabel').textContent = !ok ? 'to target' : `${unit()} to ${g ? 'middle' : 'target'}`;
  $('hint').textContent = !ball ? 'Find your course, or tap the map where your ball is. Track live works without either.'
    : !target ? 'Now tap your target on the map.' : '';
  const n = queue.length;
  $('goLive').textContent = n ? `Trace video ${done + 1}${done + n > 1 ? ` of ${done + n}` : ''}` : 'Track live';
  $('addVideos').hidden = Boolean(n || state.comp); $('noVideo').hidden = Boolean(n);
  $('skipVideo').hidden = !n;
  if (n && ok) $('hint').textContent = `${queue[0].place && !RANGE ? 'Ball placed from the video. ' : ''}${RANGE ? 'Set the target distance and club.' : 'Check ball, target and club.'}`;
  drawAhead();
  drawPutt();
  $('nearSlopes').hidden = !$('openPlan').hidden || !$('putt').hidden || Boolean(queue.length) || !looseGreen();
  fetchSlopes();
  $('hint').hidden = !$('hint').textContent;
  $('yards').hidden ||= !ok;
  $('goLive').disabled = Boolean(n && !ok); $('noVideo').disabled = !ok; // the camera works without a place on the map
}

// Nearest and furthest edge of the green along the line of play, when the target is on it.
function greenSpan(ball, target) {
  const green = state.course?.areas?.find((a) => a.kind === 'green' && inside(target, a.line));
  if (!green || distance(ball, target) < 25) return null;
  const brg = bearing(ball, target), l = green.line.map((p) => toLocal(ball, brg, p)), cut = [];
  l.forEach((a, i) => { const b = l[(i + 1) % l.length]; if ((a.x > 0) !== (b.x > 0)) cut.push(a.y - (a.x * (b.y - a.y)) / (b.x - a.x)); });
  return cut.length > 1 ? [Math.min(...cut), Math.max(...cut)] : null;
}

const SHORT = (n) => n.replace('Driver', 'Dr').replace('Hybrid', 'Hy').replace(/ (w|i)\w+$/, (_, c) => (c === 'w' ? 'W' : 'i'));
function drawClubs() {
  $('clubs').replaceChildren(...state.clubs.map((c) => {
    const b = el('button', { ariaLabel: c.name }, el('b', { textContent: SHORT(c.name) }), el('small', { textContent: fmt(c.carry * YD) }));
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', c.name === state.club);
    b.onclick = () => { state.club = c.name; persist(); drawClubs(); };
    return b;
  }));
  const on = $('clubs').querySelector('[aria-checked=true]');
  if (on) $('clubs').scrollLeft = on.offsetLeft - $('clubs').clientWidth / 2 + on.offsetWidth / 2;
}

let day = new Date().toDateString(), whole = false; // whose shots the map shows, and whether of every hole
function drawPast() {
  pastLayer.clearLayers();
  const hole = state.course?.holes[state.hole]?.ref;
  for (const s of state.shots.filter((s) => s.finish && new Date(s.at).toDateString() === day && (whole || !hole || s.hole === hole))) {
    L.polyline(s.path.map(ll), { color: '#fff', weight: 1.5, opacity: 0.6, interactive: false }).addTo(pastLayer);
    L.circleMarker(ll(s.finish), { radius: 3.5, stroke: false, fillColor: '#fff', fillOpacity: 0.9, interactive: false }).addTo(pastLayer);
  }
}

// ---------- GPS ----------
let me = null, geoError = null, watch = null, refusedIn = Infinity; // ms until a refusal
// A blocked watch never recovers, so each new request starts a fresh one.
function startGPS() {
  if (RANGE || !('geolocation' in navigator)) return;
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  geoError = null;
  const asked = performance.now();
  watch = navigator.geolocation.watchPosition((p) => {
    const first = !me;
    me = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
    geoError = null;
    mePin.setLatLng(ll(me)).addTo(map);
    if (first && !state.ball) map.setView(ll(me), 17);
    followHole();
  }, (e) => { geoError = e; refusedIn = performance.now() - asked; }, { enableHighAccuracy: true, maximumAge: 2000 });
}
// Phones show the location question best when it answers a tap. Start without one only when
// it is already allowed, or a round is under way.
if (state.course || state.range || state.pending) startGPS();
else navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted' && watch === null) startGPS(); }, () => {});
// Phones can drop the watch while the app is out of sight.
document.addEventListener('visibilitychange', () => { if (!document.hidden && watch !== null) startGPS(); });

const blocked = () => geoError?.code === 1;
// Waits for a position, asking for permission if need be.
async function fix(wait = 12000) {
  const recent = () => me && Date.now() - me.at < 60000;
  if (recent()) return;
  if (watch === null || geoError) startGPS();
  for (const end = Date.now() + wait; !recent() && !blocked() && Date.now() < end;) await new Promise((r) => setTimeout(r, 100));
}
async function here(b) {
  if (b.disabled) return null;
  b.disabled = true;
  try { await fix(); } finally { b.disabled = false; }
  if (blocked()) { locationHelp(); return null; }
  if (!me || Date.now() - me.at > 60000) { toast('No GPS signal yet. Try again in a moment, or place the marker by hand.'); return null; }
  if (me.acc > 15) toast(`GPS is only good to about ${fmt(me.acc)} ${unit()} right now. Drag the marker if it looks off.`);
  return pt(me);
}
// What to do when location is blocked, and the courses that open without it.
function locationHelp() {
  const ua = navigator.userAgent, apple = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // iPads call themselves Macs
  const other = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : /DuckDuckGo|Ddg/.test(ua) ? 'DuckDuckGo' : /GSA/.test(ua) ? 'Google' : '';
  const list = 'Open iPhone Settings, then Privacy & Security, then Location Services.';
  $('gpsWhy').textContent = refusedIn < 1000 ? 'Your phone refused without asking you, so a setting is blocking it.' : 'The app needs it to find your course and measure your shots.';
  $('gpsSteps').replaceChildren(...(!apple ? ['Allow location for this site in your browser’s settings.', 'Come back here and tap Try again.']
    : other ? [`${list} Make sure it is on.`, `Tap ${other} in that list and choose While Using the App. If ${other} isn’t listed, open this page in Safari instead.`, 'Come back here and tap Try again.']
    : [
      ...(navigator.standalone ? ['Open this page in Safari rather than from the Home Screen. Some iPhones block location there.'] : []),
      'In Safari, tap the menu at the left of the address, then More, then Website Settings. Set Location to Allow.',
      `${list} Scroll to the very bottom, tap Safari Websites and choose While Using the App.`,
      'Come back here and tap Try again. If Safari asks, tap Allow.',
    ]).map((t) => el('li', { textContent: t })));
  const known = knownPlaces({ lat: 0, lng: 0 }, Infinity);
  $('gpsCourses').replaceChildren(...(known.length ? [el('h3', { textContent: 'Open without location' })] : []), ...known.map((p) => placeButton(p.name, 'Golf course', () => { $('gpsDlg').close(); busy(() => openCourse(p, null)); })));
  $('gpsDlg').showModal();
}
$('gpsRetry').onclick = () => location.reload(); // Safari only asks again on a fresh page
$('locate').onclick = async () => {
  const p = await here($('locate'));
  if (!p) return;
  state.ball = p; persist(); drawReady();
  map.setView(ll(p), Math.max(17, map.getZoom()));
};

// ---------- Course ----------
const LOOK = {
  fairway: { stroke: false, fillColor: '#5f9f56', fillOpacity: 0.8 },
  water_hazard: { color: '#5db7ff', weight: 1, fillColor: '#3d9be9', fillOpacity: 0.45 },
  tee: { stroke: false, fillColor: '#bfe8b0', fillOpacity: 0.5 },
  bunker: { color: '#fff3cf', weight: 1, fillColor: '#f0dca4', fillOpacity: 0.7 },
  green: { color: '#fff', weight: 1.5, fillColor: '#a8ec7a', fillOpacity: 0.7 },
};
// Outlines are mapped as a few straight edges; two rounds of corner cutting make them read as turf.
const smooth = (l, n = 2) => (n ? smooth(l.flatMap((a, i) => {
  const b = l[(i + 1) % l.length], mix = (t) => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
  return [mix(0.25), mix(0.75)];
}), n - 1) : l);
function drawCourse() {
  courseLayer.clearLayers();
  const c = state.course;
  $('holeNav').hidden = !c;
  $('findCourse').hidden = RANGE || Boolean(c);
  const label = RANGE ? 'Range version: no GPS or course maps' : state.range ? `Range: ${state.range.name}` : c?.name;
  $('courseName').textContent = [state.comp && 'Competition mode', label].filter(Boolean).join(' · '); $('courseName').hidden = !$('courseName').textContent;
  if (!c) return;
  // The picture already shows the turf, so over it only the greens are traced.
  // Without one the whole course is drawn, so it still works with no signal.
  for (const a of c.areas || []) {
    if (photo && a.kind !== 'green') continue;
    const style = photo ? { color: '#fff', weight: 1.5, opacity: 0.85, fill: false } : LOOK[a.kind];
    L.polygon(smooth(a.line).map(ll), { ...style, smoothFactor: 0, interactive: false }).addTo(courseLayer);
  }
  const h = c.holes[state.hole];
  $('holeName').textContent = h ? `Hole ${h.ref}${h.par ? ` · par ${h.par}` : ''}` : 'Pick a hole';
  $('nextHole').disabled = false;
}
function goHole(d) {
  const n = state.course.holes.length;
  openHole((state.hole + d + n) % n);
}
// Tee or, when the player is already out on the hole, where they are; aiming at the green.
function openHole(i, at = null) {
  state.hole = i; state.range = null; state.holeSet = Date.now();
  arriving = pausing = null; $('otherHole').hidden = true;
  const { line } = state.course.holes[i];
  state.ball = at || line[0]; state.target = line[line.length - 1];
  persist(); drawCourse();
  if (!shot) drawReady();
  whole = false; drawPast();
  frame([state.ball, ...line.slice(at ? 1 : 0)], bearing(state.ball, state.target));
}
$('prevHole').onclick = () => goHole(state.hole < 0 ? 0 : -1);
$('nextHole').onclick = () => goHole(1);
$('holeName').onclick = () => { state.course = null; state.hole = -1; persist(); drawCourse(); };
// Moves to the next hole once the player has stood at its tee for a few seconds.
const freshMe = () => me && Date.now() - me.at < 60000 && me.acc < 50;
let arriving = null; // { i, since }
let pausing = null; // { i, since, at }: standing still at a tee that is out of order
let settling = null; // the ball put at an arriving player's feet, until they reach the tee
function followHole() {
  const holes = state.course?.holes;
  if (!holes?.length || !freshMe() || shot || queue.length || !$('liveView').hidden) return;
  // After a few hours it is another round, which can start on any hole.
  const was = Date.now() - (state.holeSet || 0) < 4 * 36e5 ? state.hole : -1, i = holeAt(holes, me, was);
  if (state.ball && state.ball === settling && i === state.hole) {
    const tee = holes[i].line[0];
    if (distance(me, tee) < distance(state.ball, tee)) { state.ball = settling = pt(me); persist(); drawReady(); }
  }
  const other = was < 0 ? -1 : otherTee(holes, me, was);
  if (other < 0) { pausing = null; $('otherHole').hidden = true; }
  else if (pausing?.i !== other || distance(me, pausing.at) > 12) { pausing = { i: other, since: Date.now(), at: pt(me) }; $('otherHole').hidden = true; }
  else if (Date.now() - pausing.since > 12000) {
    $('otherHole').textContent = `At hole ${holes[other].ref}’s tee? Switch to it`; $('otherHole').hidden = false;
    $('otherHole').onclick = () => openHole(other, pt(me));
  }
  if (i === state.hole || i < 0) { arriving = null; return; }
  if (arriving?.i !== i) { arriving = { i, since: Date.now() }; return; }
  if (Date.now() - arriving.since < 8000) return;
  const left = holes[state.hole], unscored = left && was >= 0 && tracked(left.ref) && !round()?.holes[left.ref];
  openHole(i, pt(me)); settling = state.ball;
  toast(`Now on hole ${holes[i].ref}.${unscored ? ` Hole ${left.ref} has no score yet: tap the scorecard to add it.` : ''}`);
}
const NEAR = { course: 150, range: 60 }; // metres from the edge that still count as being there
async function busy(work) {
  const b = $('findCourse');
  b.disabled = true; b.textContent = 'Looking…';
  try { await work(); } catch {
    toast('Couldn’t reach the course map service. You can still tap your target on the map.');
  } finally { b.disabled = false; b.textContent = 'Find my course'; }
}
$('findCourse').onclick = async () => {
  const b = $('findCourse');
  if (b.disabled) return;
  if (!freshMe()) { b.disabled = true; b.textContent = 'Finding you…'; await fix(); b.disabled = false; b.textContent = 'Find my course'; }
  const gps = freshMe() ? pt(me) : null;
  if (!gps && map.getZoom() < 10) return blocked() ? locationHelp() : toast('No GPS signal yet. Try again in a moment, or zoom the map in to your course.');
  return busy(async () => {
    const at = gps || pt(map.getCenter()), places = await findPlaces(at);
    const courses = places.filter((p) => !p.range && p.away <= NEAR.course), ranges = places.filter((p) => p.range && p.away <= NEAR.range);
    // Plainly on one course: open it. Otherwise ask.
    if (gps && courses.length === 1 && !ranges.length) return openCourse(courses[0], gps);
    choosePlace([...new Set([...ranges, ...places])], gps);
  });
};
const howFar = (m) => (m < 30 ? 'you’re here' : state.units === 'yd' ? `${(m / 1609.34).toFixed(1)} mi` : `${(m / 1000).toFixed(1)} km`);
function placeButton(name, note, go) {
  const b = el('button', { className: 'place' }, el('b', { textContent: name }), el('small', { textContent: note }));
  b.dataset.i = 'right'; b.onclick = go;
  return b;
}
function choosePlace(places, gps) {
  const button = (name, note, go) => placeButton(name, note, () => { $('placesDlg').close(); go(); });
  const here = gps && places[0]?.away < NEAR.course;
  $('placesNote').textContent = !places.length ? 'No courses or ranges are mapped within about 9 miles.'
    : here ? 'More than one place matches where you are.' : `You don’t seem to be on a course. These are the closest to ${gps ? 'you' : 'the middle of the map'}.`;
  $('placeList').replaceChildren(
    ...places.slice(0, 12).map((p) => button(p.name || (p.range ? 'Driving range' : 'Unnamed course'), `${p.range ? 'Driving range' : 'Golf course'} · ${gps || p.away >= 30 ? howFar(p.away) : 'on the map'}`,
      () => (p.range ? openRange(p, gps) : busy(() => openCourse(p, p.away <= NEAR.course ? gps : null))))),
    ...(gps ? [button('Somewhere else', 'Practise from where you are, with yardage rings', () => openRange(null, gps))] : []));
  $('placesDlg').showModal();
}
async function openCourse(place, gps) {
  const c = await findCourse(place.centre, place.name);
  if (!c.holes.length) return toast(`${place.name || 'This course'} has no holes mapped yet. You can still tap your target on the map.`);
  state.course = c; state.hole = -1;
  const i = gps ? holeAt(c.holes, gps) : -1;
  if (i >= 0) openHole(i, gps); else openHole(0);
  toast(`${c.name || 'Course found'}: ${c.holes.length} hole${c.holes.length > 1 ? 's' : ''}.${i >= 0 ? ` You’re on hole ${c.holes[i].ref}.` : ''}`);
}
// Hitting from one spot. Aims down the middle of the range when its outline is known.
function openRange(place, gps) {
  const from = gps && (!place || place.away <= NEAR.course) ? gps : place.centre;
  const brg = place && distance(from, place.centre) > 30 ? bearing(from, place.centre) : 0;
  state.course = null; state.hole = -1; state.range = { name: place ? place.name || 'driving range' : 'practice' };
  state.ball = from; state.target = offset(from, brg, 0, 200 * YD);
  persist(); drawCourse(); drawReady(); frameRange();
  toast('Tap the map to change your target.');
}

// ---------- Landing ----------
// Phones often reload the page during the walk to the ball, so the open shot is stored too.
function keepPending() {
  state.pending = { shot: shot.result.shot, source: shot.source, error: shot.error, confirmed: shot.confirmed, from: shot.from, target: shot.target, at: shot.at };
  persist();
}
function showShot(result, source, { from, target, confirmed, at } = { from: state.ball, target: state.target, confirmed: null }) {
  shot = { result, source, brg: bearing(from, target), from, target, confirmed, at, error: result.error };
  keepPending();
  $('ready').hidden = true; $('landed').hidden = false; planLayer.clearLayers();
  ballPin.dragging?.disable(); aimPin.dragging?.disable();
  finishPin.addTo(map);
  drawShot();
  frame([shot.from, world(result.finish), shot.target], shot.brg);
}
const world = (p) => offset(shot.from, shot.brg, p.x, p.y);

function drawShot(moveFinish = true) {
  const { result: r, error, confirmed } = shot;
  shotLayer.clearLayers();
  const path = r.path.filter((_, i) => i % 12 === 0 || i === r.path.length - 1).map((p) => ll(world(p)));
  L.polyline(path, { color: '#0e1f18', weight: 7, opacity: 0.35, interactive: false }).addTo(shotLayer);
  L.polyline(path, { color: '#e4ff3a', weight: 4, interactive: false }).addTo(shotLayer);
  L.polyline([ll(world(r.land)), ll(world(r.finish))], { color: '#e4ff3a', weight: 3, dashArray: '2 7', interactive: false }).addTo(shotLayer);
  if (!confirmed && error) {
    const u = { x: r.finish.x / r.total, y: r.finish.y / r.total }, ring = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * 2 * Math.PI, s = 2 * error.along * Math.cos(a), c = 2 * error.across * Math.sin(a);
      ring.push(ll(world({ x: r.finish.x + s * u.x + c * u.y, y: r.finish.y + s * u.y - c * u.x })));
    }
    L.polygon(ring, { color: '#e4ff3a', weight: 1, opacity: 0.7, fillOpacity: 0.14, interactive: false }).addTo(shotLayer);
  }
  if (moveFinish) finishPin.setLatLng(ll(world(r.finish)));
  $('rTotal').textContent = fmt(r.total);
  $('rTotalLabel').textContent = `${unit()} total, ${!confirmed ? 'estimated' : confirmed === 'gps' ? 'GPS confirmed' : 'confirmed'}`;
  $('rSide').textContent = sideText(r.finish.x);
  drawMetrics($('rMetrics'), r, shot.source, !confirmed, $('rMore'));
  $('atBall').hidden = onRange() || Boolean(shot.at); // a saved video: you are no longer there
  $('rNote').hidden = Boolean(confirmed);
  $('rNote').textContent = shot.at || onRange() ? 'Drag the yellow marker to where it finished.' : 'Drag the yellow marker, or use GPS at your ball.';
  $('atBall').classList.toggle('primary', !confirmed);
  $('saveShot').classList.toggle('primary', Boolean(confirmed || shot.at || onRange()));
  drawProfile(r);
  // These describe the flight, which a player may not look at during a competition.
  $('profile').toggleAttribute('hidden', Boolean(state.comp)); $('rMetrics').hidden = $('rMore').parentElement.hidden = Boolean(state.comp);
}

const hang = (r) => (r.path.length - 1) * DT;
const sideText = (x) => { const n = fmt(Math.abs(x)); return n ? `${n} ${unit()} ${x > 0 ? 'right' : 'left'}` : 'on line'; };
const speedText = (v) => (state.units === 'yd' ? Math.round(v / MPH) : Math.round(v * 3.6));
const dirText = (d) => (Math.abs(d) < 0.5 ? 'Straight' : `${Math.abs(d).toFixed(0)}° ${d > 0 ? 'right' : 'left'}`);

// Launch numbers are only shown when a camera measured them, with their likely error.
// Three lead; the rest go to `more`, or follow on when there is none.
function drawMetrics(dl, r, source, showError = true, more = null) {
  const e = showError && r.error, cam = source === 'camera';
  const carry = ['Carry', fmt(r.carry), ` ${unit()}`, e && fmt(e.along || 0)];
  const height = ['Height', fmt(r.apex), ` ${unit()}`], time = ['Hang time', hang(r).toFixed(1), ' s'], land = ['Landing angle', Math.round(r.path.descent), '°'];
  const speed = ['Ball speed', speedText(r.shot.speed), state.units === 'yd' ? ' mph' : ' km/h', e && speedText(r.shot.speed * (e.speed || 0))];
  const launch = ['Launch', r.shot.vla.toFixed(0), '°', e && Math.max(1, Math.round(e.vla || 0))];
  const rows = cam ? [carry, speed, launch, ['Start line', dirText(r.shot.hla), ''], height, time, land] : [carry, height, time, land];
  const cell = ([k, v, u, pm]) => el('div', {}, el('dt', { textContent: k }), el('dd', {}, u === '°' ? `${v}°` : String(v), el('small', { textContent: `${u === '°' ? '' : u}${pm ? ` ±${pm}` : ''}` })));
  dl.replaceChildren(...rows.slice(0, 3).map(cell));
  if (more) more.replaceChildren(...rows.slice(3).map(cell));
}

function drawProfile(r) {
  const k = Math.min(376 / r.total, 60 / r.apex), y0 = 84, x0 = 200 - (r.total * k) / 2, at = (p) => [x0 + Math.hypot(p.x, p.y) * k, y0 - p.z * k];
  const l = r.path.filter((_, i) => i % 8 === 0 || i === r.path.length - 1).map((p) => at(p).map((v) => v.toFixed(1)).join(' '));
  const top = at(r.path.reduce((a, b) => (b.z > a.z ? b : a))), end = x0 + r.total * k;
  $('profile').innerHTML = '<defs><linearGradient id="air" x2="0" y2="1"><stop stop-color="#12633f" stop-opacity=".22"/><stop offset="1" stop-color="#12633f" stop-opacity=".02"/></linearGradient></defs>'
    + `<path d="M${l.join('L')}Z" fill="url(#air)"/><path d="M4 ${y0}H396" stroke="#d5ddd7"/><path d="M${l.join('L')}" fill="none" stroke="#12633f" stroke-width="2.5" stroke-linecap="round"/>`
    + `<path d="M${x0 + r.carry * k} ${y0}H${end}" stroke="#12633f" stroke-width="2.5" stroke-dasharray="1 6" stroke-linecap="round"/><circle cx="${end}" cy="${y0}" r="4.5" fill="#12633f"/>`
    + `<text x="${top[0]}" y="${top[1] - 7}" text-anchor="middle">${fmt(r.apex)} ${unit()} high</text>`;
}

function confirmFinish(p, how, moveFinish = true) {
  const local = toLocal(shot.from, shot.brg, p);
  if (Math.hypot(local.x, local.y) < 5) { toast('That’s right where you hit from. Walk to your ball first, or drag the yellow marker.'); return false; }
  shot.result = { ...matchFinish(shot.result.shot, local), error: shot.error };
  shot.confirmed = how;
  drawShot(moveFinish);
  return true;
}
finishPin.on('drag', () => confirmFinish(pt(finishPin.getLatLng()), 'marker', false));
finishPin.on('dragend', () => { if (shot.confirmed) keepPending(); drawShot(); });
$('atBall').onclick = async () => { const was = shot, p = await here($('atBall')); if (p && shot && shot === was && confirmFinish(p, 'gps')) keepPending(); };

function closeShot() {
  shot = null; state.pending = null; persist();
  shotLayer.clearLayers(); finishPin.remove();
  ballPin.dragging?.enable(); aimPin.dragging?.enable();
  $('landed').hidden = true; $('ready').hidden = false;
  drawPast(); drawReady();
  if (onRange()) frameRange();
  else if (state.ball && state.target) frame([state.ball, state.target], distance(state.ball, state.target) > 25 ? bearing(state.ball, state.target) : turned.up);
}
$('discard').onclick = () => { nextVideo(); closeShot(); };
// finish: where it was confirmed to end up, or null to use the estimate.
function storeShot(r, source, { from, target, finish, confirmed, at }) {
  const live = !at; // not from a saved video
  at ||= Date.now();
  const c = club(), here = Boolean(from && target), brg = here && bearing(from, target), put = (p) => offset(from, brg, p.x, p.y);
  const end = here ? finish || put(r.finish) : null;
  const learned = confirmed && !state.comp && learn(c, r.carry / YD);
  state.shots.push({
    at, club: c.name, hole: state.course?.holes[state.hole]?.ref ?? null, course: state.course?.name || null,
    round: live && round()?.id, source, confirmed, speed: r.shot.speed, vla: r.shot.vla, hla: r.shot.hla, hang: hang(r), descent: r.path.descent, carry: r.carry, total: r.total, side: r.finish.x, apex: r.apex,
    from: here ? from : null, finish: end,
    path: here ? r.path.filter((_, i) => i % 40 === 0 || i === r.path.length - 1).map(put) : [],
  });
  const scored = live && round()?.holes[holeNow()?.ref];
  if (scored) scored.score++; // it was not finished after all
  if (here && !onRange()) state.ball = end; // play on from here
  const pin = holeNow()?.line.at(-1);
  if (here && pin && !onRange()) state.target = pin; // a lay-up spot is only for the one shot
  day = new Date(at).toDateString();
  persist(); drawPast();
  return learned;
}
$('saveShot').onclick = () => {
  const c = club(), before = Math.round(c.carry);
  const learned = storeShot(shot.result, shot.source, { ...shot, finish: pt(finishPin.getLatLng()) });
  nextVideo();
  closeShot();
  if (learned) drawClubs();
  if (!queue.length) toast(learned && Math.round(c.carry) !== before ? `Saved. Your usual ${c.name} carry is now ${fmt(c.carry * YD)} ${unit()}.` : 'Shot saved.');
};
$('noVideo').onclick = () => {
  const r = flight(clubShot(club()));
  r.error = { along: r.total * 0.08, across: r.total * 0.07 };
  showShot(r, 'club');
};

// ---------- Hole plan ----------
const planLayer = L.layerGroup().addTo(map);
const LEAVES = { yd: [80, 100, 120, 150], m: [70, 90, 110, 140] };
function planFor(i) {
  const c = state.course, h = c.holes[i], from = i === state.hole && state.ball ? state.ball : h.line[0];
  const list = hazards(from, h.line, c.areas), u = state.units === 'yd' ? YD : 1, all = LEAVES[state.units] || LEAVES.m;
  const leave = all.includes(state.leave) ? state.leave : all[1];
  return { h, from, list, all, leave, green: greenFrom(from, h.line, c.areas), lay: h.par === 3 ? null : layUp(from, h.line, leave * u, list) };
}
const nameOf = (z) => (z.side === 'across' ? `${z.kind} across` : `${z.greenside ? 'Greenside ' + z.kind.toLowerCase() : z.kind}, ${z.side}`);
// The next hazard under the yardages, and what clears each one beside it on the map.
function drawAhead() {
  planLayer.clearLayers();
  const on = !RANGE && state.course && state.hole >= 0 && state.ball && !queue.length;
  $('openPlan').hidden = !on;
  if (!on) return;
  const { list } = planFor(state.hole), z = list[0];
  $('planNext').textContent = z ? `${nameOf(z)}: ${fmt(z.carry)} to carry` : 'No bunkers or water mapped ahead';
  if (shot) return;
  for (const q of list) L.marker(ll(q.at), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'pin carry', html: `<span>${fmt(q.carry)}</span>`, iconSize: [44, 24] }) }).addTo(planLayer);
}
let planned = 0; // the hole shown, which can be one further on
$('openPlan').onclick = () => { planned = state.hole; drawPlan(); $('planDlg').showModal(); };
function drawPlan() {
  const { h, list, all, leave, green, lay } = planFor(planned), now = planned === state.hole;
  $('planTitle').textContent = `Hole ${h.ref}${h.par ? ` · par ${h.par}` : ''}`;
  $('planFrom').textContent = now && state.ball !== h.line[0] && distance(state.ball, h.line[0]) > 20 ? 'From your ball' : 'From the tee';
  $('planGreen').replaceChildren(...[['Front', green.front], ['Middle', green.middle], ['Back', green.back]].map(([k, v]) =>
    el('div', {}, el('dt', { textContent: k }), el('dd', {}, v === null ? '–' : fmt(v), el('small', { textContent: v === null ? '' : ` ${unit()}` })))));
  $('planSlopes').hidden = !greenMap(h);
  $('layBox').hidden = !lay && (h.par === 3 || green.middle < 150 * YD);
  $('leaves').replaceChildren(...all.map((n) => {
    const b = el('button', { textContent: n });
    b.setAttribute('aria-pressed', n === leave); b.ariaLabel = `Leave ${n} ${unit()}`;
    b.onclick = () => { state.leave = n; persist(); drawPlan(); };
    return b;
  }));
  $('layText').textContent = lay ? `Hit ${fmt(lay.carry)} ${unit()}` : 'You’re already about that close.';
  $('layNote').textContent = lay ? `Leaves ${leave} to the middle${lay.trouble ? `. ${nameOf(lay.trouble)}, close to this spot` : ''}` : '';
  $('layNote').className = lay?.trouble ? 'warn' : '';
  $('layAim').hidden = !lay || !now;
  $('layAim').onclick = () => {
    state.target = lay.at; persist(); $('planDlg').close(); drawReady();
    frame([state.ball, ...h.line.slice(1)], bearing(state.ball, state.target));
    toast('Aiming at your lay-up spot. The target goes back to the green after this shot.');
  };
  $('hazardList').replaceChildren(...(list.length ? [el('div', { className: 'hz head' }, el('span'), el('span', { textContent: 'Reach' }), el('span', { textContent: 'Carry' }))] : [el('p', { textContent: 'No bunkers or water are mapped here. Check the photo, as the map can miss some.' })]),
    ...list.map((z) => el('div', { className: `hz ${z.kind.toLowerCase()}` }, el('span', { textContent: nameOf(z) }), el('span', { textContent: fmt(z.reach) }), el('b', { textContent: fmt(z.carry) }))));
}
const planStep = (d) => () => { const n = state.course.holes.length; planned = (planned + d + n) % n; drawPlan(); };
$('planPrev').onclick = planStep(-1); $('planNextHole').onclick = planStep(1);

// ---------- Green slopes ----------
const STEPS = ['#dcebfb', '#b6d5f8', '#84b9f3', '#519ced', '#2370cd', '#0f4a96']; // under 1%, 2%, ... 5% and over
const FLAT = 0.004; // two surveys of the same greens differ by about this much
const greenAt = (p) => (RANGE || state.comp || !p ? null : slopesFor(p));
const greenMap = (h) => greenAt(h?.line.at(-1));
// Fetch what is near, then show the buttons that depend on it.
function fetchSlopes() {
  if (RANGE) return;
  const places = [...(state.course?.holes || []).map((h) => h.line.at(-1)), state.ball, state.target].filter(Boolean);
  if (places.length) loadSlopes(places).then((fresh) => { if (fresh && !shot) drawReady(); });
}
const spots = {}; // where ball and hole were put, by course and hole
let reading = null;
// i: a hole of the course, or -1 for the green under the target or ball where no holes are mapped.
function openGreen(i) {
  const h = state.course?.holes[i], g = h ? greenMap(h) : looseGreen(), pin = h ? h.line.at(-1) : g.at, ring = g.line;
  const from = h ? h.line.at(-2) : state.ball && !inside(state.ball, ring) ? state.ball : offset(pin, 0, 0, -50), brg = bearing(from, pin);
  const spot = spots[`${g.at.lat},${g.at.lng}`] ||= {};
  spot.hole ||= inside(pin, ring) ? pin : g.at;
  if ((!h || i === state.hole) && state.ball && slopeAt(g, state.ball) && inside(state.ball, ring)) {
    if (spot.from !== state.ball) { spot.from = state.ball; spot.ball = state.ball; } // GPS moved it
  }
  spot.ball ||= [5, 3, 1.5].map((d) => offset(spot.hole, brg, 0, -d)).find((p) => inside(p, ring)) || g.at;
  if (distance(spot.ball, spot.hole) < 1) spot.hole = offset(spot.ball, brg, 0, 4);
  reading = { g, brg, ring, spot };
  $('greenTitle').textContent = h ? `Hole ${h.ref} green` : 'Green';
  $('greenNote').textContent = `Arrows point downhill, and you play in from the bottom. From a ${g.year ? `${g.year} ` : ''}USGS aerial survey, so small ripples and later changes won’t show.${g.changed ? ' An older survey shows a different shape, so this green may have been rebuilt.' : ''}`;
  const at = ring.map((p) => toLocal(pin, brg, p)), xs = at.map((p) => p.x), ys = at.map((p) => p.y);
  const box = { x: Math.min(...xs) - 1.5, y: Math.min(...ys) - 1.5, w: Math.max(...xs) - Math.min(...xs) + 3, h: Math.max(...ys) - Math.min(...ys) + 3 };
  Object.assign(reading, { box, at: (p) => { const q = toLocal(pin, brg, p); return { x: q.x - box.x, y: box.h - (q.y - box.y) }; }, back: (x, y) => offset(pin, brg, x + box.x, box.h - y + box.y) });
  const outline = ring.map((p) => { const q = reading.at(p); return `${q.x.toFixed(2)},${q.y.toFixed(2)}`; }).join(' ');
  let cells = '', arrows = '';
  for (let y = 0; y < box.h; y += 0.5) for (let x = 0; x < box.w; x += 0.5) {
    const s = slopeAt(g, reading.back(x + 0.25, y + 0.25));
    if (s) cells += `<rect x="${x}" y="${y}" width=".52" height=".52" fill="${STEPS[Math.min(5, Math.floor(Math.hypot(s.e, s.n) * 100))]}"/>`;
  }
  for (let y = 1.5; y < box.h; y += 3) for (let x = 1.5; x < box.w; x += 3) {
    const p = reading.back(x, y), s = inside(p, ring) && slopeAt(g, p), size = s && Math.hypot(s.e, s.n);
    if (!size || size < FLAT) continue;
    const turn = (Math.atan2(-s.e, -s.n) - brg) * 180 / Math.PI, len = Math.min(1.15, 0.5 + size * 18);
    arrows += `<path transform="translate(${x} ${y}) rotate(${turn.toFixed(0)})" d="M0 ${len}V${-len}M-.42 ${-len + 0.5}L0 ${-len}L.42 ${-len + 0.5}"/>`;
  }
  const svg = $('greenMap');
  svg.setAttribute('viewBox', `0 0 ${box.w.toFixed(2)} ${box.h.toFixed(2)}`);
  svg.innerHTML = `<defs><clipPath id="turf"><polygon points="${outline}"/></clipPath></defs><g clip-path="url(#turf)">${cells}</g><polygon class="edge" points="${outline}"/><g class="down">${arrows}</g>`
    + '<line id="puttLine"/><g id="cup"><circle class="grab" r="2.6"/><circle r=".75" class="hole"/><path d="M0 0V-3.4L2 -2.6L0 -1.8"/></g><g id="dot"><circle class="grab" r="2.6"/><circle r=".75" class="ball"/></g>';
  readPutt();
  if (!$('greenDlg').open) $('greenDlg').showModal();
}
function readPutt() {
  const { g, spot, at } = reading, a = at(spot.ball), b = at(spot.hole), r = putt(g, spot.ball, spot.hole);
  $('dot').setAttribute('transform', `translate(${a.x} ${a.y})`); $('cup').setAttribute('transform', `translate(${b.x} ${b.y})`);
  for (const [k, v] of Object.entries({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })) $('puttLine').setAttribute(k, v);
  const pc = (v) => `${(Math.abs(v) * 100).toFixed(1)}%`, ft = state.units === 'yd';
  const rows = r ? [
    ['Distance', `${Math.round(ft ? r.length / 0.3048 : r.length)}`, ft ? ' ft' : ' m'],
    [Math.abs(r.up) < FLAT ? 'Up or down' : r.up > 0 ? 'Uphill' : 'Downhill', Math.abs(r.up) < FLAT ? 'Level' : pc(r.up), ''],
    [Math.abs(r.right) < FLAT ? 'Left or right' : r.right > 0 ? 'Falls left' : 'Falls right', Math.abs(r.right) < FLAT ? 'Level' : pc(r.right), ''],
  ] : [];
  $('puttRead').replaceChildren(...rows.map(([k, v, u]) => el('div', {}, el('dt', { textContent: k }), el('dd', {}, v, el('small', { textContent: u })))));
}
{
  const svg = $('greenMap');
  let held = null;
  const where = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  svg.onpointerdown = (e) => {
    const p = where(e), far = (k) => { const q = reading.at(reading.spot[k]); return Math.hypot(q.x - p.x, q.y - p.y); };
    held = far('ball') < far('hole') ? 'ball' : 'hole';
    svg.setPointerCapture(e.pointerId); svg.onpointermove(e);
  };
  svg.onpointermove = (e) => {
    if (!held) return;
    const p = where(e), q = reading.back(p.x, p.y);
    if (inside(q, reading.ring)) { reading.spot[held] = q; readPutt(); }
  };
  svg.onpointerup = svg.onpointercancel = () => { held = null; };
}
const looseGreen = () => greenAt(state.target) || greenAt(state.ball);
$('nearSlopes').onclick = () => openGreen(-1);
$('planSlopes').onclick = () => openGreen(planned);
$('puttSlopes').onclick = () => openGreen(state.hole);

// ---------- Scorecard ----------
const holeNow = () => state.course?.holes[state.hole];
// The round being played: a new one starts on another course, or after ten hours without a change.
function round() {
  const c = state.course;
  if (!c || RANGE) return null;
  const r = state.round;
  if (r && r.course === c.name && Date.now() - r.last < 36e6) return r;
  endRound();
  return state.round = { id: Date.now(), last: Date.now(), course: c.name, holes: {}, list: c.holes.map(({ ref, par }) => ({ ref, par })) };
}
function endRound() {
  const r = state.round;
  state.round = null;
  if (!r || !Object.keys(r.holes).length) return false;
  state.rounds = [r, ...state.rounds].slice(0, 100);
  return true;
}
const tracked = (ref) => { const r = round(); return state.shots.filter((s) => s.round === r.id && s.hole === ref).length; };
function setHole(ref, e) {
  const r = round();
  r.holes[ref] = e; r.last = Date.now();
  persist(); drawReady();
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

let early = null; // the hole where the player said they are not putting yet
// On the green, asking for putts takes the place of the clubs.
function drawPutt() {
  const h = holeNow(), r = !queue.length && h && round(), e = r?.holes[h.ref], pin = h?.line.at(-1);
  const green = h && state.course.areas?.find((a) => a.kind === 'green' && inside(pin, a.line));
  const there = r && state.ball && (green ? inside(state.ball, green.line) : distance(state.ball, pin) < 12);
  const n = r ? tracked(h.ref) : 0, on = Boolean(there && n && early !== `${r.id}/${h.ref}/${n}`);
  $('putt').hidden = !on;
  $('yards').hidden = $('clubs').hidden = $('dock').hidden = on;
  if (on) $('openPlan').hidden = true;
  $('openCard').hidden = !r;
  if (r) {
    const t = totals(r.list, r.holes);
    $('openCard').textContent = !t.holes ? 'Scorecard' : `${t.over === null ? t.score : toPar(t.over)} thru ${t.holes}`;
  }
  if (!on) return;
  $('hint').textContent = '';
  $('puttSlopes').hidden = Boolean(e) || !greenMap(h); $('notYet').hidden = Boolean(e);
  $('puttAsk').hidden = Boolean(e); $('puttDone').hidden = !e;
  if (!e) { $('puttTitle').textContent = 'How many putts?'; $('puttNote').textContent = `On the green in ${n}.`; return; }
  const last = state.hole === state.course.holes.length - 1;
  $('puttTitle').textContent = `${called(e.score, h.par)}${e.score === 1 || !h.par ? '' : `, ${e.score}`}`;
  $('puttNote').textContent = [e.putts !== null && plural(e.putts, 'putt'), $('openCard').textContent].filter(Boolean).join(' · ');
  $('puttNext').textContent = last ? 'See scorecard' : 'Next hole';
}
$('puttAsk').querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { const { ref } = holeNow(); setHole(ref, start(tracked(ref), +b.dataset.n)); }; });
$('notYet').onclick = () => { const { ref } = holeNow(); early = `${round().id}/${ref}/${tracked(ref)}`; drawReady(); };
$('puttNext').onclick = () => (state.hole === state.course.holes.length - 1 ? openCard() : goHole(1));
$('puttEdit').onclick = () => openCard();

let picked = null; // the hole being changed on the card
function openCard() {
  picked = holeNow()?.ref ?? round().list[0].ref;
  drawCard(); $('cardDlg').showModal();
}
$('openCard').onclick = openCard;
function drawCard() {
  const r = round(), h = r.list.find((x) => x.ref === picked), e = r.holes[picked], t = totals(r.list, r.holes);
  $('cardTitle').textContent = r.course || 'Scorecard';
  $('cardTotals').replaceChildren(...[
    ['Score', t.holes ? String(t.score) : '–', t.over === null ? '' : ` ${toPar(t.over)}`],
    ['Putts', t.putted ? String(t.putts) : '–', ''],
    ['Greens hit', t.putted ? String(t.greens) : '–', t.putted ? ` of ${t.putted}` : ''],
  ].map(([k, v, u]) => el('div', {}, el('dt', { textContent: k }), el('dd', {}, v, el('small', { textContent: u })))));
  $('editHole').textContent = `Hole ${h.ref}${h.par ? ` · par ${h.par}` : ''}`;
  $('editName').textContent = e ? called(e.score, h.par) : 'No score yet';
  $('scoreNow').textContent = e ? e.score : '–'; $('puttsNow').textContent = e?.putts ?? '–';
  $('clearHole').hidden = !e;
  $('cardGrid').replaceChildren(...cardRows(r, picked, (ref) => { picked = ref; drawCard(); }));
  $('endRound').hidden = !t.holes;
  $('pastRounds').replaceChildren(...(state.rounds.length ? [el('h3', { textContent: 'Past rounds' })] : []), ...state.rounds.map((p, i) => {
    const s = totals(p.list, p.holes), del = el('button', { className: 'link bad', textContent: 'Delete' });
    del.onclick = twice(del, 'Sure?', () => { state.rounds.splice(i, 1); persist(); drawCard(); });
    return el('details', { className: 'more' },
      el('summary', {}, el('span', {}, el('b', { textContent: p.course || 'Unnamed course' }),
        el('small', { textContent: [new Date(p.id).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), plural(s.holes, 'hole'), s.putted && plural(s.putts, 'putt')].filter(Boolean).join(' · ') })),
      el('strong', { textContent: `${s.score}${s.over === null ? '' : ` (${toPar(s.over)})`}` })), ...cardRows(p), del);
  }));
}
// Nine holes to a row. Circles are under par and squares over, as on a paper card.
function cardRows(r, on, pick) {
  const rows = [], cell = (v, cls = '') => el('span', { textContent: v, className: cls });
  for (let i = 0; i < r.list.length; i += 9) {
    const nine = r.list.slice(i, i + 9), t = totals(nine, r.holes);
    rows.push(el('div', { className: 'nine' },
      el('div', {}, cell('Hole'), cell('Par'), cell('Score'), cell('Putts')),
      ...nine.map((h) => {
        const e = r.holes[h.ref], d = e && h.par ? e.score - h.par : 0;
        const b = el(pick ? 'button' : 'div', {}, cell(h.ref), cell(h.par ?? '–'), cell(e?.score ?? '·', d < 0 ? 'under' : d > 0 ? 'over' : ''), cell(e?.putts ?? '·'));
        if (pick) {
          b.ariaLabel = `Hole ${h.ref}, ${e ? `score ${e.score}` : 'no score'}`; b.setAttribute('aria-pressed', h.ref === on);
          b.onclick = () => pick(h.ref);
        }
        return b;
      }),
      el('div', {}, cell(r.list.length > 9 ? (i ? 'In' : 'Out') : 'Total'), cell(nine.every((h) => h.par) ? nine.reduce((s, h) => s + h.par, 0) : '–'), cell(t.holes ? t.score : '·'), cell(t.putted ? t.putts : '·'))));
  }
  return rows;
}
const change = (f, d) => () => { const h = round().list.find((x) => x.ref === picked); setHole(picked, f(round().holes[picked] || (tracked(picked) && f === nudgePutts ? start(tracked(picked), 2) : null), d, h.par)); drawCard(); };
$('scoreUp').onclick = change(nudgeScore, 1); $('scoreDown').onclick = change(nudgeScore, -1);
$('puttsUp').onclick = change(nudgePutts, 1); $('puttsDown').onclick = change(nudgePutts, -1);
$('clearHole').onclick = () => { delete round().holes[picked]; persist(); drawReady(); drawCard(); };
// Two taps for what can't be undone, since some hosts block confirm boxes.
function twice(b, ask, act) {
  let sure = 0;
  return () => {
    if (sure) { clearTimeout(sure); sure = 0; return act(); }
    const was = b.textContent;
    b.textContent = ask;
    sure = setTimeout(() => { sure = 0; b.textContent = was; }, 3000);
  };
}
$('endRound').onclick = twice($('endRound'), 'Tap again to finish', () => {
  $('endRound').textContent = 'Finish round';
  endRound(); persist(); drawReady(); $('cardDlg').close();
  toast('Round saved. You’ll find it at the bottom of the scorecard.');
});

// ---------- Live tracking ----------
const canvas = $('overlay'), g = canvas.getContext('2d');
let traced = null; // { result, still, aim, ball, at } once a flight has been found
let clipOn = false;
const clip = new Clip($('cam'));
const source = () => (clipOn ? clip : live);
const placed = () => Boolean(state.ball && state.target); // or only the camera's numbers
const view = (W, H, aim = state.aim, camHeight = state.camHeight) => ({
  width: W, height: H, fov: state.fov, camHeight,
  targetDist: placed() ? distance(state.ball, state.target) : 200 * YD, target: { x: aim.x * W, y: aim.y * H },
});
let painting = 0;
const live = new Live($('cam'), {
  box: (W, H) => ballBox(view(W, H), state.box),
  aim: (W, H) => ({ x: state.aim.x * W, y: state.aim.y * H }),
  frame: () => { // frames can come faster than the screen is redrawn
    if (painting) return;
    painting = requestAnimationFrame(() => { painting = 0; paint(); showQuality(); showGauge(); });
  },
  state: say,
  strike: analyse,
});

// What the camera is giving, twice a second, so a slow phone or dim light is plain to see.
let shownAt = 0, lastCamera = 'not opened';
function showQuality() {
  if (performance.now() - shownAt < 500) return;
  shownAt = performance.now();
  const q = live.quality;
  $('quality').hidden = !q || clipOn || !['placing', 'ready'].includes(live.state);
  if (!q) return;
  // The rate that matters goes on screen; the rest is for problem reports.
  const detail = `${q.lines}p, camera ${q.camera || '?'}, reading ${Math.round(q.fps)} frames/s${q.direct ? ' direct' : ''}`;
  if (q.fps > 1) lastCamera = detail;
  $('quality').textContent = `${Math.round(q.fps)} fps`; $('quality').title = detail;
  $('quality').className = q.fps < 45 ? 'low' : '';
}

// How far away the ball is, from how big it looks, and which way to move.
const GOOD = [2, 4], SCALE = [0.5, 6]; // metres; simulated shots read equally well across GOOD
const far = (m) => (state.units === 'yd' ? `${Math.round(m / 0.3048)} ft` : `${m.toFixed(1)} m`);
const sized = (W, H, aim, b) => (b ? makeCamera(view(W, H, aim)).bySize(b, b.wide) : null);
const onScale = (m) => `${(100 * (Math.min(SCALE[1], Math.max(SCALE[0], m)) - SCALE[0])) / (SCALE[1] - SCALE[0])}%`;
$('gaugeGood').style.left = onScale(GOOD[0]);
$('gaugeGood').style.width = `${100 * (GOOD[1] - GOOD[0]) / (SCALE[1] - SCALE[0])}%`;
let gaugedAt = 0;
function showGauge() {
  if (performance.now() - gaugedAt < 200) return;
  gaugedAt = performance.now();
  $('gauge').hidden = clipOn || !['placing', 'ready'].includes(live.state);
  const n = live.near, fresh = n && gaugedAt / 1000 - n.now < 1.5;
  const m = fresh && sized(live.W, live.H, liveAim(), n).dist;
  $('gaugeAt').hidden = !m;
  $('gauge').className = m >= GOOD[0] && m <= GOOD[1] ? 'good' : '';
  if (!m) { $('gaugeText').textContent = live.state === 'ready' ? 'Ball hidden' : `Stand ${far(GOOD[0])} to ${far(GOOD[1])} behind the ball`; return; }
  $('gaugeAt').style.left = onScale(m);
  $('gaugeText').textContent = `${far(m)}: ${m < GOOD[0] ? `move back ${far(Math.max(0.3, GOOD[0] - m))}` : m > GOOD[1] ? `move ${far(Math.max(0.3, m - GOOD[1]))} closer` : 'good distance'}`;
}
// The phone's height: measured from the ball when set to automatic, else as chosen.
function heightFrom(W, H, aim, b) {
  const h = state.autoHeight && b?.wide && sized(W, H, aim, b).height;
  if (h > 0.04 && h < 2.5) { state.camHeight = h; persist(); }
  return state.camHeight;
}

const SAY = {
  starting: ['Starting camera…', 'Allow the camera and microphone. The microphone listens for the strike.'],
  placing: ['Point at your target', 'Put the cross on your target, then tap the ball.'],
  ready: ['Ready. Hit when you like', ''],
  striking: ['Got the strike', 'Tracing the flight…'],
};
function say(s) {
  if (s === 'off') return;
  $('scrub').hidden = $('vNext').hidden = $('vManual').hidden = $('vStrike').hidden = true;
  if (SAY[s]) [$('vTitle').textContent, $('vHelp').textContent] = SAY[s];
  if (s === 'ready') {
    $('vHelp').textContent = makeCamera({ ...view(live.W, live.H, liveAim()), ball: live.ball })
      ? 'Hold still and don’t follow the ball.'
      : 'The ball must sit below the cross. Drag the cross onto your target.';
  }
  $('setup').hidden = !['placing', 'ready'].includes(s);
  if ($('setup').hidden) $('quality').hidden = $('gauge').hidden = true;
  $('vMetrics').hidden = $('vMap').hidden = s !== 'traced';
  $('vAgain').hidden = !['ready', 'traced', 'lost'].includes(s);
  $('vAgain').textContent = { ready: 'Aim again', traced: 'Save, next shot' }[s] || 'Try again';
}
// Where the target is in the picture now, as fractions.
const liveAim = () => (live.aim ? { x: live.aim.x / live.W, y: live.aim.y / live.H } : state.aim);

function drawSetup() {
  $('liveClub').replaceChildren(...state.clubs.map((c) => el('option', { textContent: c.name, value: c.name })));
  $('liveClub').value = state.club;
  const known = [...$('holding').options].some((o) => +o.value === state.camHeight);
  $('holding').value = state.autoHeight ? 'auto' : known ? String(state.camHeight) : 'other';
}
$('liveClub').onchange = () => { state.club = $('liveClub').value; persist(); drawClubs(); };
$('holding').onchange = () => {
  state.autoHeight = $('holding').value === 'auto';
  if (!state.autoHeight) state.camHeight = +$('holding').value;
  persist(); if (live.state === 'ready') say('ready'); paint(); };

$('goLive').onclick = async () => {
  if (queue.length) return openClip();
  if (!navigator.mediaDevices?.getUserMedia) return toast('This page can’t use the camera. Open it from a secure (https) address.');
  $('liveView').hidden = false;
  drawSetup();
  traced = null; paint();
  $('tilt').hidden = true;
  try { await live.start(); if (!RANGE) watchTilt(); } catch (e) {
    closeLive();
    toast(e.name === 'NotAllowedError' ? RANGE ? 'No camera yet. If you just allowed it, tap Track live again. If not, open this page in Safari rather than the Claude app.' : 'Camera or microphone is blocked. In Safari, tap the menu left of the address, then More, then Website Settings, and allow both. Then reload.'
      : e.name === 'NotFoundError' ? 'No camera and microphone found on this device.' : 'The camera couldn’t start. Close other apps using it and try again.');
  }
};
function closeLive() {
  if (clipOn) clip.close(); else live.stop();
  clipOn = false; traced = null;
  $('loupe').hidden = true;
  removeEventListener('devicemotion', onMotion);
  $('liveView').hidden = true;
  if (!shot) drawReady();
}
$('vCancel').onclick = closeLive;
$('vAgain').onclick = () => {
  if (traced) { // keep the shot without leaving the camera
    storeShot(traced.result, 'camera', { from: state.ball, target: state.target, finish: null, confirmed: null });
    toast('Shot saved.');
  }
  traced = null; live.reset();
};
$('vMap').onclick = () => { const { result } = traced, at = clipOn ? queue[0].time : undefined;
  closeLive();
  showShot(result, 'camera', { from: state.ball, target: state.target, confirmed: null, at }); };
document.addEventListener('visibilitychange', () => { if (document.hidden && live.state !== 'off') { closeLive(); toast('Tracking stopped while the app was in the background.'); } });

// A leaning phone skews direction, so warn about it.
let lean = 0;
function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x === null) return;
  const deg = Math.atan2(Math.abs(a.x), Math.abs(a.y)) * 57.3;
  lean += (Math.min(deg, 90 - deg) - lean) * 0.1; // upright or sideways are both fine
  $('tilt').hidden = lean < 2 || !['placing', 'ready'].includes(live.state);
  $('tilt').textContent = `Phone leans ${Math.round(lean)}°. Level it`;
}
function watchTilt() {
  $('tilt').hidden = true;
  const on = () => { if (live.state !== 'off') addEventListener('devicemotion', onMotion); };
  const ask = window.DeviceMotionEvent?.requestPermission;
  if (ask) ask.call(window.DeviceMotionEvent).then((r) => { if (r === 'granted') on(); }, () => {});
  else addEventListener('devicemotion', onMotion);
}

async function analyse(strike) {
  const run = live.run, aim = { x: strike.aim.x / strike.W, y: strike.aim.y / strike.H };
  const height = heightFrom(strike.W, strike.H, aim, { ...strike.ball, wide: strike.wide });
  const cam = makeCamera({ ...view(strike.W, strike.H, aim, height), ball: strike.ball });
  let result = null;
  if (cam) {
    const frames = await findBlobs(strike, (f) => { if (live.run === run) $('vHelp').textContent = `Tracing the flight… ${Math.round(f * 100)}%`; });
    if (live.run !== run) return;
    result = track(frames, cam, clubShot(club()), strike.W, strike.H);
  }
  live.set('done');
  if (!result) {
    live.beep(300, 0.4);
    say('lost');
    $('vTitle').textContent = 'Lost the ball';
    $('vHelp').textContent = 'The strike was heard but the ball couldn’t be followed. More sky and less glare help.';
    return;
  }
  live.beep(1320, 0.25);
  reveal(result, strike.still);
}

function reveal(result, still) {
  traced = { result, still, at: performance.now() };
  say('traced');
  $('vMap').hidden = !placed();
  if (clipOn) { $('vAgain').hidden = true; $('vManual').hidden = false; }
  $('vTitle').textContent = `${fmt(result.total)} ${unit()}, ${sideText(result.finish.x)}`;
  $('vHelp').textContent = `Estimated from ${result.matches.length} ${clipOn && clip.points.length ? 'taps' : 'frames'}. ${clipOn ? 'If the line is wrong, tap the ball yourself.' : ''}`;
  drawMetrics($('vMetrics'), result, 'camera');
  animate();
}

function animate() {
  if (!traced) return;
  paint();
  if (performance.now() - traced.at < 2500) requestAnimationFrame(animate);
}

let fit = null;
function paint() {
  if ($('liveView').hidden) return;
  const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  g.clearRect(0, 0, W, H);
  const src = source();
  if (!src.W || src.state === 'starting' || src.state === 'opening') return;
  const z = clipOn && !traced ? zoom : { s: 1 }, k = Math.min(W / src.W, H / src.H) * z.s;
  const place = (size, room, c) => (size * k <= room ? (room - size * k) / 2 : Math.min(0, Math.max(room - size * k, room / 2 - c * k)));
  fit = { k, x: place(src.W, W, z.x), y: place(src.H, H, z.y), dpr };
  if (traced) { g.fillStyle = '#0e1f18'; g.fillRect(0, 0, W, H); }
  if (clipOn) { // drawn here rather than by the video element, so that it can zoom
    g.fillStyle = '#0e1f18'; g.fillRect(0, 0, W, H);
    if (!traced) g.drawImage(clip.v, fit.x, fit.y, src.W * k, src.H * k);
  }
  const X = (x) => fit.x + x * k, Y = (y) => fit.y + y * k;
  const stroke = (color, w) => {
    g.lineJoin = g.lineCap = 'round';
    g.lineWidth = (w + 3) * dpr; g.strokeStyle = 'rgb(16 35 28 / .7)'; g.stroke();
    g.lineWidth = w * dpr; g.strokeStyle = color; g.stroke();
  };
  g.save();
  g.beginPath(); g.rect(fit.x, fit.y, src.W * k, src.H * k); g.clip();
  if (traced) {
    g.drawImage(traced.still, fit.x, fit.y, src.W * k, src.H * k);
    const shown = traced.result.trace.filter((p) => p.t <= ((performance.now() - traced.at) / 2200) * traced.result.trace.at(-1).t);
    g.beginPath();
    shown.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y))));
    stroke('#e4ff3a', 3);
  } else if (clipOn) {
    const ring = (p, r, c) => { g.beginPath(); g.arc(X(p.x), Y(p.y), r * dpr, 0, 7); stroke(c, 2); };
    if (clip.ball && ['ball', 'aim'].includes(clip.state)) ring(clip.ball, 9, '#fff');
    if (clip.aim && clip.state === 'aim') ring({ x: clip.aim.x * clip.W, y: clip.aim.y * clip.H }, 9, '#e4ff3a');
    if (clip.state === 'manual') clip.points.forEach((p) => { if (Math.abs(p.mt - clip.time) < 0.4 / clip.fps) ring(p.raw, 8, '#e4ff3a'); });
  } else {
    const ready = live.state !== 'placing', aim = liveAim(), ax = X(aim.x * live.W), ay = Y(aim.y * live.H);
    const box = ballBox(view(live.W, live.H), state.box);
    if (ready && live.ball) {
      g.beginPath(); g.moveTo(X(live.ball.x), Y(live.ball.y) - 16 * dpr); g.lineTo(ax, ay + 16 * dpr);
      g.setLineDash([5 * dpr, 8 * dpr]); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#e4ff3a'; g.stroke(); g.setLineDash([]);
    } else if (box) {
      const x0 = X(box.x0), x1 = X(box.x1), y0 = Y(box.y0), y1 = Y(box.y1), c = Math.min(18 * dpr, (y1 - y0) / 3);
      g.beginPath(); // target line, from the box to the cross
      g.moveTo((x0 + x1) / 2, y0); g.lineTo(ax, ay + 16 * dpr);
      g.setLineDash([5 * dpr, 8 * dpr]); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff'; g.stroke(); g.setLineDash([]);
      g.beginPath();
      for (const [x, y, dx, dy] of [[x0, y0, c, c], [x1, y0, -c, c], [x0, y1, c, -c], [x1, y1, -c, -c]]) { g.moveTo(x + dx, y); g.lineTo(x, y); g.lineTo(x, y + dy); }
      stroke(ready ? '#e4ff3a' : '#fff', ready ? 4 : 3);
    }
    const s = 14 * dpr;
    g.beginPath(); g.moveTo(ax - s, ay); g.lineTo(ax + s, ay); g.moveTo(ax, ay - s); g.lineTo(ax, ay + s);
    stroke('#fff', 2);
    if (live.ball) { g.beginPath(); g.arc(X(live.ball.x), Y(live.ball.y), Math.max(live.ball.r * k * 1.6, 9 * dpr), 0, 7); stroke('#e4ff3a', 2.5); }
  }
  g.restore();
}
addEventListener('resize', paint);

// Takes hold of the box or the cross, whichever is under the finger. It then moves by
// as much as the finger does, so nothing jumps and the other one stays put.
// A plain tap picks a ball, or brings the cross there.
let held = null;
const onPicture = (e) => {
  const b = canvas.getBoundingClientRect();
  return { x: ((e.clientX - b.left) * fit.dpr - fit.x) / fit.k, y: ((e.clientY - b.top) * fit.dpr - fit.y) / fit.k };
};
function grab(e) {
  held = null;
  if (!fit || traced || !['placing', 'ready'].includes(live.state)) return;
  paint(); // the picture changes size with the panel below, maybe since the last frame
  const p = onPicture(e), reach = (34 * fit.dpr) / fit.k, aim = liveAim();
  const box = live.state === 'placing' && ballBox(view(live.W, live.H), state.box);
  const cross = { x: aim.x * live.W, y: aim.y * live.H };
  const inBox = box && p.x > box.x0 - reach / 2 && p.x < box.x1 + reach / 2 && p.y > box.y0 - reach / 2 && p.y < box.y1 + reach / 2;
  held = { key: null, p, x: e.clientX, y: e.clientY, moved: false };
  if (Math.hypot(p.x - cross.x, p.y - cross.y) < reach) Object.assign(held, { key: 'aim', dx: cross.x - p.x, dy: cross.y - p.y });
  else if (inBox) Object.assign(held, { key: 'box', dx: (box.x0 + box.x1) / 2 - p.x, dy: (box.y0 + box.y1) / 2 - p.y });
}
function moveTo(key, x, y) {
  const clamp = (v) => Math.min(0.98, Math.max(0.02, v));
  state[key] = { x: clamp(x / live.W), y: clamp(y / live.H) };
  if (key === 'aim' && live.state === 'ready') live.setAim({ x: state.aim.x * live.W, y: state.aim.y * live.H });
  if (key === 'box') live.maybe = null;
  paint();
}
function drag(e) {
  if (!held || !fit || traced) return;
  if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > 6) held.moved = true;
  if (!held.moved || !held.key) return;
  const p = onPicture(e);
  moveTo(held.key, p.x + held.dx, p.y + held.dy);
}
function letGo() {
  if (held && !held.moved && held.key !== 'aim') {
    // Keep the box where the ball was, ready for the next one.
    if (live.pick(held.p)) state.box = { x: live.ball.x / live.W, y: live.ball.y / live.H };
    else if (held.p.y < live.H * 0.65) moveTo('aim', held.p.x, held.p.y);
  }
  if (held && live.state === 'ready') say('ready');
  held = null;
}

// One finger marks; two fingers zoom and move the picture of a saved video.
let zoom = { s: 1, x: 0, y: 0 }, undo = null, pinch = null;
const fingers = new Map();
const touch = (e) => (clipOn ? touchClip(e) : drag(e));
const spread = () => {
  const [a, b] = [...fingers.values()], r = canvas.getBoundingClientRect();
  return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
};
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (clipOn && fingers.size === 2 && fit) {
    if (undo) { Object.assign(clip, undo); step(clip.state); } // the first finger was not a mark
    const p = spread();
    pinch = { d: p.d, s: zoom.s, x: (p.x * fit.dpr - fit.x) / fit.k, y: (p.y * fit.dpr - fit.y) / fit.k };
    $('loupe').hidden = true;
  } else if (fingers.size === 1) {
    if (!clipOn) grab(e);
    undo = { ball: clip.ball, aim: clip.aim, points: clip.points };
    touch(e);
  }
};
canvas.onpointermove = (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!pinch) return touch(e);
  if (fingers.size < 2) return;
  const p = spread(), s = Math.min(10, Math.max(1, (pinch.s * p.d) / pinch.d)), k = (fit.k / zoom.s) * s;
  // Keep the point that was between the fingers between the fingers.
  zoom = { s, x: pinch.x - (p.x * fit.dpr - canvas.width / 2) / k, y: pinch.y - (p.y * fit.dpr - canvas.height / 2) / k };
  paint();
};
canvas.onpointerup = canvas.onpointercancel = (e) => {
  fingers.delete(e.pointerId);
  if (!fingers.size) {
    pinch = undo = null;
    if (!clipOn) letGo();
  }
  $('loupe').hidden = true; persist();
};

// ---------- Saved videos ----------
$('addVideos').onclick = () => $('files').click();
$('files').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  const infos = await Promise.all(files.map(async (file) => ({ file, ...(await readInfo(file).catch(() => ({ place: null, time: file.lastModified }))) })));
  queue = infos.sort((a, b) => a.time - b.time); done = 0;
  placeVideo(); drawReady();
};
function placeVideo() {
  const v = queue[0];
  if (!v) return;
  if (v.place && !RANGE) { state.ball = v.place; persist(); map.setView(ll(v.place), Math.max(16, map.getZoom())); }
  toast(`Video from ${new Date(v.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. ${v.place || RANGE ? 'Now set the target and club.' : 'Mark where you hit it from, the target and the club.'}`);
}
function nextVideo() {
  if (!queue.length) return;
  queue.shift(); done++;
  placeVideo();
}
$('skipVideo').onclick = () => { nextVideo(); drawReady(); };

const CLIP = {
  opening: ['Finding your swing…', ''],
  ball: ['Mark the ball', 'Touch the ball at rest. If you can’t see it, slide back to just before you swing.'],
  aim: ['Mark the target', 'Touch the ground far away, straight along the line you were aiming.'],
  tracing: ['Tracing the flight…', ''],
  strike: ['Find the strike', 'Stop on the last frame before the ball leaves.'],
  manual: ['Tap the ball in flight', ''],
};
function step(s, help) {
  clip.state = s; traced = null;
  $('vTitle').textContent = CLIP[s][0];
  $('vHelp').textContent = help || (s === 'manual' ? `Pinch to zoom in, then step forward and touch the ball in 3 or more frames. ${clip.points.length} marked.` : CLIP[s][1]);
  $('scrub').hidden = !['ball', 'strike', 'manual'].includes(s);
  $('slow').hidden = s !== 'ball';
  $('setup').hidden = s !== 'aim';
  $('vMetrics').hidden = $('vMap').hidden = $('vAgain').hidden = $('vManual').hidden = true;
  $('vStrike').hidden = s !== 'manual';
  $('vNext').hidden = ['opening', 'tracing'].includes(s);
  $('vNext').textContent = s === 'ball' ? 'Next' : 'Trace flight';
  $('vNext').disabled = (s === 'ball' && !clip.ball) || (s === 'aim' && !clip.aim) || (s === 'manual' && clip.points.length < 3);
  paint();
}
async function openClip() {
  clipOn = true; traced = null; fit = null; zoom = { s: 1, x: 0, y: 0 };
  $('liveView').hidden = false; $('tilt').hidden = true;
  drawSetup(); $('slow').value = '1';
  step('opening');
  try {
    if (!(await clip.open(queue[0].file, (f) => { if (clip.state === 'opening') $('vHelp').textContent = `${Math.round(f * 100)}%`; }))) return;
    $('seek').max = clip.duration; $('seek').value = clip.time;
    step('ball');
  } catch (e) { if (clipOn) closeLive(); toast(e.message); }
}
let seeking = false, wanted = null, heading = 0;
async function go(t) {
  wanted = heading = Math.min(clip.duration, Math.max(0, t));
  if (seeking) return;
  seeking = true;
  while (wanted !== null) { const w = wanted; wanted = null; await clip.seek(w); }
  seeking = false;
  $('seek').value = clip.time;
  if (clipOn) paint();
}
$('seek').oninput = () => go(+$('seek').value);
// Quick presses add up even while the video is still catching up.
const nudge = (n) => go((seeking ? heading : clip.time) + n / clip.fps);
$('stepBack').onclick = () => nudge(-1);
$('fwd').onclick = () => nudge(1);

function touchClip(e) {
  if (!fit || traced || seeking || !['ball', 'aim', 'manual'].includes(clip.state)) return;
  const b = canvas.getBoundingClientRect();
  const p = {
    x: Math.min(clip.W, Math.max(0, ((e.clientX - b.left) * fit.dpr - fit.x) / fit.k)),
    y: Math.min(clip.H, Math.max(0, ((e.clientY - b.top) * fit.dpr - fit.y) / fit.k)),
  };
  if (clip.state === 'manual') {
    const t = (clip.time - clip.impact) / clip.slow, move = clip.moveAt(clip.time);
    if (t <= 0) { $('vHelp').textContent = 'Step forward to a frame after the strike first.'; return; }
    clip.points = clip.points.filter((q) => Math.abs(q.t - t) > 0.002)
      .concat({ ...toRef(move, p.x, p.y, clip.W, clip.H), t, raw: p, mt: clip.time }).sort((a, c) => a.t - c.t);
  } else if (clip.state === 'ball') { clip.ball = p; clip.markAt = clip.time; }
  else clip.aim = { x: p.x / clip.W, y: p.y / clip.H };
  step(clip.state);
  const l = $('loupe'), lg = l.getContext('2d'), corner = e.clientX < 160 && e.clientY < 170;
  const z = clip.v.videoWidth / clip.W, half = (15 * fit.dpr) / fit.k;
  l.hidden = false;
  l.style.left = corner ? 'auto' : '12px'; l.style.right = corner ? '12px' : 'auto';
  lg.fillStyle = '#000'; lg.fillRect(0, 0, 240, 240);
  lg.drawImage(clip.v, (p.x - half) * z, (p.y - half) * z, 2 * half * z, 2 * half * z, 0, 0, 240, 240);
  lg.strokeStyle = '#e4ff3a'; lg.lineWidth = 2;
  lg.beginPath(); lg.arc(120, 120, 22, 0, 7); lg.moveTo(120, 112); lg.lineTo(120, 128); lg.moveTo(112, 120); lg.lineTo(128, 120); lg.stroke();
}

const clipCam = () => makeCamera({ ...view(clip.W, clip.H, clip.aim, clip.height), ball: clip.ball });
async function traceClip() {
  const run = clip.run;
  if (clip.state === 'aim') { // the marked frame is still showing
    const b = clip.sizeBall((clipCam()?.f || 1500) * 0.0427 / 3);
    clip.height = heightFrom(clip.W, clip.H, clip.aim, b);
  }
  const cam = clipCam();
  if (!cam) { clip.ball = null; return step('ball', 'The ball must sit below the target in the picture. Mark it again.'); }
  zoom = { s: 1, x: 0, y: 0 };
  step('tracing');
  const part = (a, b) => (f) => { if (clip.run === run) $('vHelp').textContent = `${Math.round((a + f * b) * 100)}%`; };
  try {
    const depth = Math.hypot(cam.ballPos.x, cam.ballPos.y, clip.height || state.camHeight);
    const strike = await clip.read((cam.f * 0.0427) / depth, part(0, 0.6));
    if (!strike) return;
    const frames = await findBlobs(strike, part(0.6, 0.4));
    if (clip.run !== run) return;
    clip.list.forEach((f) => { f.gray = null; }); // only the camera moves are still needed
    clip.points = [];
    const result = track(frames, cam, clubShot(club()), clip.W, clip.H);
    if (result) return reveal(result, clip.still);
    if (clip.guesses.length) { clip.strike = clip.guesses.shift(); return traceClip(); } // maybe that was a neighbour
    await go(clip.strike);
    if (clip.run === run) step('manual', 'Couldn’t follow the ball. If this isn’t the moment you hit it, tap Wrong moment. If it is, pinch to zoom, step forward and touch the ball in 3 or more frames.');
  } catch (e) { if (clip.run === run) step('strike', e.message); }
}
$('vNext').onclick = async () => {
  // Let the picture catch up first, so the frame used is the frame asked for.
  const from = clip.state;
  while (seeking) await new Promise((r) => setTimeout(r, 30));
  if (!clipOn || clip.state !== from) return;
  if (clip.state === 'ball') { clip.slow = +$('slow').value; zoom = { s: 1, x: 0, y: 0 }; showMark(); }
  else if (clip.state === 'aim') traceClip();
  else if (clip.state === 'strike') { clip.strike = clip.time; clip.guesses = []; traceClip(); }
  else if (clip.state === 'manual') reveal(fitPoints(clip.points, clipCam(), clubShot(club()), clip.W), clip.still);
};
// Ball and target are marked on the same frame.
async function showMark() { await go(clip.markAt); if (clipOn) step('aim'); }
$('vManual').onclick = async () => { clip.points = []; await go(clip.strike); if (clipOn) step('manual'); };
$('vStrike').onclick = () => step('strike');

// ---------- Dialogs ----------
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

function drawShots() {
  const list = [];
  let head = '';
  state.shots.map((s, i) => ({ s, i })).reverse().forEach(({ s, i }) => {
    const date = new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), h = [s.hole ? `Hole ${s.hole}` : s.course || 'Practice', date].join(' · ');
    if (h !== head) list.push(el('h3', { textContent: head = h }));
    const del = el('button', { className: 'round del', ariaLabel: `Delete ${s.club}, ${fmt(s.total)} ${unit()}` });
    del.dataset.i = 'trash';
    del.onclick = () => { state.shots.splice(i, 1); persist(); drawShots(); drawPast(); };
    const show = el('button', { className: 'go' }, el('b', { textContent: s.club }),
      el('span', { textContent: `${sideText(s.side)}${s.confirmed ? '' : ' · estimated'}` }), el('strong', { textContent: `${fmt(s.total)} ${unit()}` }));
    show.dataset.i = 'right';
    show.onclick = () => {
      if (!s.finish) return toast('This shot was tracked without a place on the map.');
      $('shotsDlg').close();
      day = new Date(s.at).toDateString(); whole = true; drawPast();
      frame([s.from, s.finish], bearing(s.from, s.finish));
    };
    list.push(el('div', { className: 'shot' }, show, del));
  });
  $('shotList').replaceChildren(...(list.length ? list : [el('p', { textContent: 'No shots yet. Saved shots appear here and on the map.' })]));
  $('clearShots').hidden = $('exportShots').hidden = $('editShots').hidden = !list.length;
  if (!list.length) editing(false);
  drawStats();
}
const editing = (on) => { $('shotsDlg').classList.toggle('editing', on); $('editShots').textContent = on ? 'Done' : 'Edit'; };
$('editShots').onclick = () => editing(!$('shotsDlg').classList.contains('editing'));
// Per club: how far it carries, and where it misses, as one standard deviation about the average.
const WIDE = 40 * YD; // half the width of the miss scale
function drawStats() {
  const by = new Map();
  for (const s of state.shots) if (s.source === 'camera' || s.confirmed) by.set(s.club, [...(by.get(s.club) || []), s]);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, pos = (x) => 50 + 50 * Math.max(-1, Math.min(1, x / WIDE));
  $('stats').replaceChildren(...state.clubs.filter((c) => by.has(c.name)).map((c) => {
    const l = by.get(c.name), side = l.map((s) => s.side), m = mean(side), sd = l.length > 2 ? Math.sqrt(mean(side.map((x) => (x - m) ** 2))) : 0;
    const band = el('i'), dot = el('u');
    band.style.left = `${pos(m - sd)}%`; band.style.width = `${pos(m + sd) - pos(m - sd)}%`; dot.style.left = `${pos(m)}%`;
    return el('div', { className: 'club' },
      el('div', {}, el('b', { textContent: c.name }), el('small', { textContent: `${l.length} shot${l.length > 1 ? 's' : ''}` })),
      el('div', { className: 'miss' }, el('div', { className: 'line' }, band, dot), el('small', { textContent: `${sideText(m)}${sd ? ` ±${fmt(sd)}` : ''}` })),
      el('strong', { textContent: fmt(mean(l.map((s) => s.carry))) }, el('small', { textContent: `${unit()} carry` })));
  }));
}
$('exportShots').onclick = () => {
  const cols = ['time', 'club', 'hole', 'source', 'confirmed', 'ball_speed_mps', 'launch_deg', 'direction_deg', 'carry_m', 'total_m', 'offline_m', 'height_m', 'hang_s', 'descent_deg', 'finish_lat', 'finish_lng'];
  const num = (v, d = 1) => (typeof v === 'number' ? v.toFixed(d) : '');
  const cell = (v) => { const t = String(v); return `"${(/^[=+@-]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
  const lines = state.shots.map((s) => {
    const cam = s.source === 'camera';
    return [new Date(s.at).toISOString(), cell(s.club), cell(s.hole ?? ''), s.source, s.confirmed || '', cam ? num(s.speed) : '', cam ? num(s.vla) : '', cam ? num(s.hla) : '',
      num(s.carry), num(s.total), num(s.side), num(s.apex), num(s.hang), num(s.descent), num(s.finish?.lat, 6), num(s.finish?.lng, 6)].join(',');
  });
  const text = [cols.join(','), ...lines].join('\n');
  if (RANGE) {
    window.claude?.use('downloads').then((d) => (d ? d.save({ filename: 'golf-shots.csv', data: text }) : Promise.reject()))
      .catch((e) => { if (e?.code !== 'declined') toast('The file couldn’t be saved here.'); });
    return;
  }
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: 'golf-shots.csv' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('openShots').onclick = () => { editing(false); drawShots(); $('shotsDlg').showModal(); };
// Two taps to delete, since some hosts block confirm boxes.
$('clearShots').onclick = () => {
  const b = $('clearShots');
  if (!b.dataset.sure) {
    b.dataset.sure = '1'; b.textContent = `Delete ${state.shots.length}?`;
    setTimeout(() => { delete b.dataset.sure; b.textContent = 'Delete all'; }, 3000);
    return;
  }
  delete b.dataset.sure; b.textContent = 'Delete all';
  state.shots = []; persist(); drawShots(); drawPast();
};

function numberField(input, get, set) {
  input.value = get();
  input.onchange = () => {
    const v = parseFloat(input.value);
    if (v >= +input.min && v <= +input.max) { set(v); persist(); }
    input.value = get();
  };
}
function drawSettings() {
  $('comp').checked = Boolean(state.comp);
  $('units').value = state.units;
  numberField($('camHeight'), () => +state.camHeight.toFixed(2), (v) => { state.camHeight = v; state.autoHeight = false; });
  numberField($('fov'), () => state.fov, (v) => { state.fov = v; });
  $('carries').replaceChildren(...state.clubs.map((c) => {
    const input = el('input', { type: 'number', inputMode: 'numeric', min: 20, max: 400 });
    numberField(input, () => fmt(c.carry * YD), (v) => { c.carry = state.units === 'yd' ? v : v / YD; });
    return el('label', { className: 'field' }, c.name, input);
  }));
}
$('units').onchange = () => { state.units = $('units').value; persist(); drawSettings(); drawRings(); if (shot) drawShot(); else drawReady(); };
// Competition mode turns off what Rule 4.3 does not let a player use during a round: slopes, and
// reading a shot's flight or adjusting to it. Distances and the score stay.
function applyComp() {
  $('goLive').hidden = $('openShots').hidden = Boolean(state.comp);
  $('noVideo').textContent = state.comp ? 'Mark shot' : 'No camera';
  $('noVideo').classList.toggle('primary', Boolean(state.comp)); $('noVideo').classList.toggle('tile', !state.comp);
  if (state.comp) { queue = []; done = 0; }
}
$('comp').onchange = () => { state.comp = $('comp').checked; persist(); applyComp(); drawCourse(); if (shot) drawShot(); else drawReady(); };
$('openSettings').onclick = () => { drawSettings(); $('settingsDlg').showModal(); };

applyComp(); drawClubs(); drawCourse(); drawPast(); drawReady();
if (RANGE) { $('locate').hidden = true; drawRings(); frameRange(); }
if (state.pending) {
  const { shot: s, error, source, ...rest } = state.pending;
  showShot({ ...flight(s), error }, source, rest);
}
if (!RANGE && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- Problem reports ----------
const VERSION = '2026-12-31h';
const faults = [];
addEventListener('error', (e) => { faults.push(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`); faults.splice(0, faults.length - 5); });
addEventListener('unhandledrejection', (e) => { faults.push(String(e.reason?.message || e.reason)); faults.splice(0, faults.length - 5); });
// What is needed to look into a problem, and nothing that says where or who the player is.
function reportText() {
  const s = state.shots[state.shots.length - 1];
  return ['Ball Flight problem report', '', 'What happened:', '', 'What I expected:', '', '--- details ---',
    `Version: ${VERSION}${RANGE ? ' range' : ''}`, `Phone: ${navigator.userAgent}`, `Screen: ${innerWidth} x ${innerHeight}`,
    `Camera: ${lastCamera}`, `Direct reading supported: ${Boolean(window.Worker && window.VideoFrame)}`,
    `Location: ${RANGE ? 'off' : me ? `good to ${Math.round(me.acc)} m` : geoError ? `error ${geoError.code} after ${Math.round(refusedIn)} ms` : 'waiting'}`,
    `Phone height: ${state.camHeight.toFixed(2)} m${state.autoHeight ? ' (automatic)' : ''}`,
    `Last shot: ${s ? `${s.club}, ${s.source}, ${fmt(s.total)} ${unit()}, ${sideText(s.side)}${s.confirmed ? ', finish confirmed' : ''}` : 'none'}`,
    `Errors: ${faults.join(' | ') || 'none'}`].join('\n');
}
$('report').onclick = async () => {
  const text = reportText(), box = $('reportText');
  if (navigator.share) {
    try { await navigator.share({ title: 'Ball Flight problem report', text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  box.value = text; box.hidden = false;
  try { await navigator.clipboard.writeText(text); $('report').textContent = 'Copied. Paste it in a message'; } catch { box.focus(); box.select(); }
};
