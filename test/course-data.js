// A made-up course in the shape Overpass returns, with a neighbour. Metres from O.
import { offset } from '../src/geo.js';
export const O = { lat: 33.5, lng: -82.02 };
const g = (...l) => l.map(([x, y]) => { const p = offset(O, 0, x, y); return { lat: p.lat, lon: p.lng }; });
const blob = (x, y, rx, ry) => g(...Array.from({ length: 13 }, (_, i) => [x + rx * Math.cos((i * Math.PI) / 6), y + ry * Math.sin((i * Math.PI) / 6)]));
const way = (tags, geometry) => ({ type: 'way', tags, geometry });
const box = (a, b, c, d) => g([a, b], [c, b], [c, d], [a, d], [a, b]);
export const overpass = () => ({ elements: [
  way({ golf: 'hole', ref: '10', par: '3' }, g([60, 200], [60, 340])),
  way({ golf: 'hole', ref: '2', par: '4' }, g([60, 375], [130, 300], [130, 20])),
  way({ golf: 'hole', ref: '1', par: '4' }, g([0, 0], [10, 200], [0, 350])),
  way({ golf: 'green' }, blob(0, 350, 14, 11)), way({ golf: 'green' }, blob(130, 20, 13, 12)), way({ golf: 'green' }, blob(60, 340, 10, 10)),
  way({ golf: 'fairway' }, blob(6, 180, 20, 110)), way({ golf: 'fairway' }, blob(130, 170, 19, 110)),
  way({ golf: 'bunker' }, blob(-22, 345, 6, 8)), way({ golf: 'bunker' }, blob(20, 330, 5, 7)),
  way({ golf: 'lateral_water_hazard' }, blob(-45, 230, 16, 45)), way({ golf: 'tee' }, blob(0, 0, 5, 7)),
  { type: 'relation', tags: { leisure: 'golf_course', name: 'Pine Test GC' }, members: [{ role: 'outer', geometry: box(-100, -40, 250, 420) }] },
  way({ leisure: 'golf_course', name: 'Next Door Links' }, box(700, -40, 1100, 420)),
  way({ golf: 'hole', ref: '1', par: '5' }, g([800, 0], [800, 400])),
] });
const bounds = (a, b, c, d) => { const [p, q] = g([a, b], [c, d]); return { minlat: p.lat, minlon: p.lon, maxlat: q.lat, maxlon: q.lon }; };
export const places = () => ({ elements: [
  { type: 'way', tags: { leisure: 'golf_course', name: 'Next Door Links' }, bounds: bounds(700, -40, 1100, 420) },
  { type: 'way', tags: { golf: 'driving_range', name: 'Swing Barn' }, bounds: bounds(400, 250, 500, 550) },
  { type: 'relation', tags: { leisure: 'golf_course', name: 'Pine Test GC' }, bounds: bounds(-100, -40, 250, 420) },
] });
