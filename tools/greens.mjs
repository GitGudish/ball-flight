// Lists the outlines of the greens on the built-in courses, for tools/slopes.py.
import { KNOWN } from '../src/known.js';
import { inside } from '../src/course.js';
const out = KNOWN.flatMap((c) => c.holes.map((h) => c.areas.find((a) => a.kind === 'green' && inside(h.line.at(-1), a.line))).filter(Boolean));
console.log(JSON.stringify(out.map((a) => a.line.map((p) => [p.lat, p.lng]))));
