// Distances for planning a hole: what it takes to reach and to clear each hazard, and where to lay up.
import { distance, bearing, toLocal, offset } from './geo.js';
import { inside } from './course.js';
const WIDE = 32, GREENSIDE = 32; // metres from the line of play; from the end of the hole

// How far along the hole a point lies, and how far right of the line of play.
export function progress(line, p) {
  let best = null, start = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], len = distance(a, line[i]), q = toLocal(a, bearing(a, line[i]), p), y = Math.max(0, Math.min(len, q.y));
    const gap = Math.hypot(q.x, q.y - y);
    if (!best || gap < best.gap) best = { gap, along: start + y, off: q.x };
    start += len;
  }
  return best;
}
const length = (line) => line.slice(1).reduce((s, p, i) => s + distance(line[i], p), 0);
const dense = (ring) => ring.flatMap((a, i) => {
  const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(distance(a, b) / 3));
  return Array.from({ length: n }, (_, k) => ({ lat: a.lat + ((b.lat - a.lat) * k) / n, lng: a.lng + ((b.lng - a.lng) * k) / n }));
});
// Where a straight shot from `from` enters and leaves an outline.
function cut(from, brg, ring) {
  const l = ring.map((p) => toLocal(from, brg, p)), y = [];
  l.forEach((a, i) => { const b = l[(i + 1) % l.length]; if ((a.x > 0) !== (b.x > 0)) y.push(a.y - (a.x * (b.y - a.y)) / (b.x - a.x)); });
  const ahead = y.filter((v) => v > 0);
  return ahead.length > 1 ? [Math.min(...ahead), Math.max(...ahead)] : null;
}

// Bunkers and water still ahead, nearest first. Distances are straight from `from`: along the line of
// play when the hazard lies across it, otherwise straight at the hazard.
export function hazards(from, line, areas = []) {
  const total = length(line), me = progress(line, from).along;
  let run = 0;
  const next = line.slice(1).find((p, i) => (run += distance(line[i], p)) > me + 5) || line[line.length - 1];
  return areas.filter((a) => a.kind === 'bunker' || a.kind === 'water_hazard').map((a) => {
    if (inside(from, a.line)) return null;
    const l = dense(a.line).map((p) => ({ p, ...progress(line, p) })), close = l.filter((q) => q.gap < WIDE);
    if (!close.length || Math.max(...close.map((q) => q.along)) < me + 10) return null;
    const right = close.some((q) => q.off > 2), left = close.some((q) => q.off < -2);
    const across = right && left ? cut(from, bearing(from, next), a.line) : null;
    const mid = close.reduce((s, q) => ({ lat: s.lat + q.p.lat / close.length, lng: s.lng + q.p.lng / close.length }), { lat: 0, lng: 0 });
    const far = close.map((q) => distance(from, q.p));
    const [reach, carry] = across || cut(from, bearing(from, mid), a.line) || [Math.min(...far), Math.max(...far)];
    const off = close.reduce((s, q) => s + q.off, 0);
    return {
      kind: a.kind === 'bunker' ? 'Bunker' : 'Water', side: across ? 'across' : off > 0 ? 'right' : 'left', reach, carry,
      greenside: Math.min(...close.map((q) => q.along)) > total - GREENSIDE, at: across ? offset(from, bearing(from, next), 0, carry) : mid, line: a.line,
    };
  }).filter(Boolean).sort((a, b) => a.carry - b.carry);
}

// The point on the line of play that leaves `leave` metres to the middle of the green, or null when the
// ball is already about that close. `trouble` is a hazard within a few steps of it.
export function layUp(from, line, leave, list = []) {
  const total = length(line), want = total - leave;
  if (want < progress(line, from).along + 35) return null;
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const len = distance(line[i - 1], line[i]);
    if (run + len >= want) {
      const at = offset(line[i - 1], bearing(line[i - 1], line[i]), 0, want - run);
      return { at, carry: distance(from, at), trouble: list.find((h) => inside(at, h.line) || dense(h.line).some((p) => distance(p, at) < 12)) || null };
    }
    run += len;
  }
  return null;
}

// Front, middle and back of the green as seen from the ball.
export function greenFrom(from, line, areas = []) {
  const pin = line[line.length - 1], green = areas.find((a) => a.kind === 'green' && inside(pin, a.line));
  const ends = green && !inside(from, green.line) && cut(from, bearing(from, pin), green.line);
  return { front: ends ? ends[0] : null, middle: distance(from, pin), back: ends ? ends[1] : null };
}
