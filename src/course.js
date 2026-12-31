// Golf courses from OpenStreetMap, through the public Overpass API.
import { distance } from './geo.js';
import { KNOWN } from './known.js';
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const AREAS = ['fairway', 'water_hazard', 'lateral_water_hazard', 'tee', 'bunker', 'green']; // drawn in this order

const pts = (g) => g.map((p) => ({ lat: p.lat, lng: p.lon }));
const middle = (l) => ({ lat: l.reduce((s, p) => s + p.lat, 0) / l.length, lng: l.reduce((s, p) => s + p.lng, 0) / l.length });

export function inside(p, ring) {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) is = !is;
  }
  return is;
}

// The course called `name`, or the one `at` is on, or else the nearest, with only its own holes.
export function parseCourse(json, at, name = '') {
  const all = json.elements || [];
  const grounds = all.filter((e) => e.tags?.leisure === 'golf_course').map((e) => ({
    name: String(e.tags.name || '').slice(0, 60),
    rings: (e.type === 'relation' ? (e.members || []).filter((m) => m.role !== 'inner') : [e]).filter((m) => m.geometry?.length > 2).map((m) => pts(m.geometry.filter(Boolean))),
  })).filter((c) => c.rings.length);
  const gap = (c) => (c.rings.some((r) => inside(at, r)) ? 0 : Math.min(...c.rings.flat().map((p) => distance(at, p))));
  const ways = all.filter((e) => e.type === 'way' && e.geometry?.length > 1 && e.tags?.golf)
    .map((e) => ({ kind: e.tags.golf, tags: e.tags, line: pts(e.geometry.filter(Boolean)) }));
  // A course can be drawn without its holes, so prefer the nearest one that has some.
  const mine = (c) => ways.filter((w) => c.rings.some((r) => inside(middle(w.line), r)));
  grounds.sort((a, b) => gap(a) - gap(b));
  const best = grounds.find((c) => name && c.name === name) || grounds.find((c) => mine(c).some((w) => w.kind === 'hole'));
  const own = best ? mine(best) : ways;
  const holes = own.filter((w) => w.kind === 'hole').map((w) => ({
    ref: String(w.tags.ref || w.tags.name || '?').slice(0, 12),
    par: parseInt(w.tags.par, 10) || null,
    line: w.line,
  }));
  holes.sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  const areas = own.filter((w) => AREAS.includes(w.kind) && w.line.length > 3)
    .map((w) => ({ kind: w.kind.replace('lateral_', ''), line: w.line }))
    .sort((a, b) => AREAS.indexOf(a.kind) - AREAS.indexOf(b.kind));
  return { name: best?.name || '', holes, areas };
}

// Courses and driving ranges, nearest first, with how far away each one's edge is.
export function parsePlaces(json, at) {
  return (json.elements || []).map((e) => {
    const b = e.bounds || (e.lat !== undefined && { minlat: e.lat, maxlat: e.lat, minlon: e.lon, maxlon: e.lon });
    if (!b || !e.tags) return null;
    const range = e.tags.golf === 'driving_range' || e.tags.leisure === 'golf_driving_range';
    const edge = { lat: Math.min(b.maxlat, Math.max(b.minlat, at.lat)), lng: Math.min(b.maxlon, Math.max(b.minlon, at.lng)) };
    return {
      range, name: String(e.tags.name || '').slice(0, 60), away: distance(at, edge),
      centre: { lat: (b.minlat + b.maxlat) / 2, lng: (b.minlon + b.maxlon) / 2 },
    };
  }).filter(Boolean).sort((a, b) => a.away - b.away);
}

// About 100 m is precise enough to find a course, so send no more than that.
const around = (at, radius) => `(around:${radius},${at.lat.toFixed(3)},${at.lng.toFixed(3)})`;

// Courses opened before, kept on the phone so they open at once and without signal.
const SAVED = 'ball-flight-courses', KEEP = 30, FRESH = 60 * 864e5;
const saved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || []; } catch { return []; } };
function keep(course) {
  if (!course.name || !course.holes.length) return;
  const l = [{ ...course, at: Date.now() }, ...saved().filter((c) => c.name !== course.name || apart(c, course) > 5000)].slice(0, KEEP);
  // Storage is limited: let the oldest go until it fits.
  while (l.length) { try { localStorage.setItem(SAVED, JSON.stringify(l)); return; } catch { l.pop(); } }
}
const apart = (a, b) => distance(a.holes[0].line[0], b.holes[0].line[0]);

// Built-in and saved courses near `at`, in the same form as the mapped ones.
export function knownPlaces(at, radius = 15000) {
  return [...KNOWN, ...saved()].map((c) => {
    const l = [...c.holes, ...c.areas].flatMap((x) => x.line);
    return { range: false, name: c.name, mappedAs: c.mappedAs, away: Math.max(0, Math.min(...l.map((p) => distance(at, p))) - 60), centre: middle(l) };
  }).filter((p) => p.away <= radius);
}

export async function findPlaces(at, radius = 15000) {
  const near = around(at, radius), known = knownPlaces(at, radius);
  let mapped = [];
  try {
    mapped = parsePlaces(await ask(`[out:json][timeout:25];(nwr["leisure"="golf_course"]${near};nwr["golf"="driving_range"]${near};nwr["leisure"="golf_driving_range"]${near};);out tags bb;`), at);
  } catch (e) { if (!known.length) throw e; }
  const have = new Set(known.flatMap((p) => [p.name, p.mappedAs]));
  return [...known, ...mapped.filter((p) => p.range || !have.has(p.name))].sort((a, b) => a.away - b.away);
}

export async function findCourse(at, name, radius = 2500) {
  const known = KNOWN.find((c) => c.name === name);
  if (known) return structuredClone(known);
  const old = saved().find((c) => c.name === name && distance(c.holes[0].line[0], at) < 5000);
  if (old && Date.now() - old.at < FRESH) return plain(old);
  try {
    const c = await fetchCourse(at, name, radius);
    keep(c);
    return c.holes.length || !old ? c : plain(old);
  } catch (e) { if (old) return plain(old); throw e; }
}
const plain = ({ name, holes, areas }) => ({ name, holes, areas });
async function fetchCourse(at, name, radius) {
  const near = around(at, radius);
  return parseCourse(await ask(`[out:json][timeout:25];(nwr["leisure"="golf_course"]${near};way["golf"~"^(hole|${AREAS.join('|')})$"]${near};);out geom;`), at, name);
}

async function ask(q) {
  const res = await fetch(ENDPOINT, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`course service returned ${res.status}`);
  return res.json();
}

// Metres from a point to a hole's centre line.
export function toLine(p, line) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(distance(a, b) / 10));
    for (let k = 0; k <= n; k++) best = Math.min(best, distance(p, { lat: a.lat + ((b.lat - a.lat) * k) / n, lng: a.lng + ((b.lng - a.lng) * k) / n }));
  }
  return best;
}

const TEE = 35, ON = 80; // metres
const teesNear = (holes, p) => holes.map((h, i) => ({ i, d: distance(p, h.line[0]) })).filter((t) => t.d < TEE).sort((a, b) => a.d - b.d);
// Which hole someone standing at `p` is playing, given the one they were on (-1 if none).
// Once a round is going it only ever moves to the next hole in order: the walk from one hole
// to the next often passes other tees, and those must not count.
export function holeAt(holes, p, was = -1) {
  const now = holes[was];
  if (!now) {
    const tee = teesNear(holes, p)[0];
    if (tee) return tee.i;
    const [line] = holes.map((h, i) => ({ i, d: toLine(p, h.line) })).sort((a, b) => a.d - b.d);
    return line?.d < ON ? line.i : -1;
  }
  const next = (was + 1) % holes.length, tee = distance(p, holes[next].line[0]);
  const green = distance(p, now.line[now.line.length - 1]), near = toLine(p, now.line);
  if (near < ON && green > 120) return was; // still playing it
  return tee < TEE && tee < green ? next : was; // the next tee can be beside the green being putted
}
// Another hole whose tee they are at, out of order. Worth offering, never worth assuming.
export function otherTee(holes, p, was) {
  const tee = teesNear(holes, p)[0];
  return !tee || tee.i === was || tee.i === (was + 1) % holes.length ? -1 : tee.i;
}
