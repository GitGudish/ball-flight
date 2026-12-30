// Turns a Leaflet map so the hole always plays up the screen. Leaflet only draws north-up,
// so the map is a square that covers its frame at any angle and is turned as a whole;
// touches are turned back before Leaflet sees them.
import * as L from '../vendor/leaflet.js';

let angle = 0; // radians, clockwise from north, of what is up
const spin = (x, y, a) => new L.Point(x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a));

// Leaflet measures a drag along the screen; markers and the map need it along the turned map.
const down = L.Draggable.prototype._onDown, move = L.Draggable.prototype._onMove;
L.Draggable.include({
  _onDown(e) { down.call(this, e); if (this._parentScale) this._parentScale = { x: 1, y: 1 }; },
  _onMove(e) {
    if (!angle || !this._startPoint || (e.touches && e.touches.length > 1)) return move.call(this, e);
    const f = e.touches ? e.touches[0] : e, s = this._startPoint, d = spin(f.clientX - s.x, f.clientY - s.y, angle);
    const at = { clientX: s.x + d.x, clientY: s.y + d.y };
    return move.call(this, {
      ...at, touches: e.touches && [at], target: e.target, type: e.type, cancelable: e.cancelable,
      preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation(),
    });
  },
});

export function upright(map, frame) {
  const box = map.getContainer();
  map.mouseEventToContainerPoint = (e) => {
    const r = frame.getBoundingClientRect(), p = spin(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, angle);
    return p.add(map.getSize().divideBy(2));
  };
  const size = () => {
    const w = frame.clientWidth, h = frame.clientHeight, side = Math.ceil(Math.hypot(w, h) / 2) * 2;
    if (!side || box.offsetWidth === side && box.dataset.at === `${w},${h}`) return;
    box.dataset.at = `${w},${h}`;
    Object.assign(box.style, { width: `${side}px`, height: `${side}px`, left: `${(w - side) / 2}px`, top: `${(h - side) / 2}px` });
    map.invalidateSize({ animate: false });
  };
  new ResizeObserver(size).observe(frame);
  const turn = (up) => {
    angle = up;
    box.style.transform = up ? `rotate(${-up}rad)` : '';
    box.style.setProperty('--up', `${up}rad`); // markers and labels turn back by this much
  };
  // Shows all the points inside the part of the frame that nothing covers.
  const show = (points, { up = angle, pad, max = 20, animate = false }) => {
    size(); turn(up);
    const w = frame.clientWidth, h = frame.clientHeight, Z = 18;
    const l = points.map((p) => { const q = map.project([p.lat, p.lng], Z); return spin(q.x, q.y, -up); });
    const b = L.bounds(l), s = b.getSize(), fw = w - pad.left - pad.right, fh = h - pad.top - pad.bottom;
    const z = Math.min(max, Math.floor((Z + Math.log2(Math.min(fw / Math.max(s.x, 1), fh / Math.max(s.y, 1)))) * 8) / 8);
    const k = 2 ** (z - Z), c = b.getCenter().multiplyBy(k);
    const q = spin(c.x - (pad.left - pad.right) / 2, c.y - (pad.top - pad.bottom) / 2, up);
    map.setView(map.unproject(q, z), z, { animate });
  };
  size();
  return { turn, show, get up() { return angle; } };
}
