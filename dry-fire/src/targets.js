// Paper and steel targets, and how they react to being hit.
import { CircleGeometry, ExtrudeGeometry, Group, Shape, ShapeGeometry, InstancedMesh, Matrix4, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, CylinderGeometry } from 'three';
import { CONFIG } from './config.js';
import { blotches, box, canvas, grain, merged } from './draw.js';
import { CUT, place, shapeOf } from './rules.js';

const { paper: P, octagon: O, plate: PL, popper: PO, feel: F } = CONFIG, MARKS = 60;

const paperMap = (white) => canvas(720, 1200, (g, w, h) => {
  const k = w / P.w, at = (z) => [w / 2 - (z.w * k) / 2, h / 2 - (z.y + z.h / 2) * k, z.w * k, z.h * k];
  g.fillStyle = white ? '#dfe1dc' : '#b98f5c'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 9) { g.fillStyle = `rgba(80,50,20,${0.03 + Math.random() * 0.05})`; g.fillRect(x, 0, 4, h); } // corrugation
  blotches(g, w, h, 40, '70,42,16', 0.14, 160); grain(g, w, h, 20);
  if (white) { // a no-shoot: crossed out so it can't be mistaken for a target
    g.strokeStyle = '#b3392b'; g.lineWidth = 46; g.beginPath(); g.moveTo(90, 90); g.lineTo(w - 90, h - 90); g.moveTo(w - 90, 90); g.lineTo(90, h - 90); g.stroke(); return;
  }
  [...P.zones].reverse().forEach((z) => {
    const r = at(z); if (z.points === 5) { g.fillStyle = 'rgba(255,240,210,.16)'; g.fillRect(...r); }
    if (z.points === 1) return;
    g.strokeStyle = 'rgba(52,31,12,.85)'; g.lineWidth = 4; g.setLineDash([16, 7]); g.strokeRect(...r); g.setLineDash([]);
    g.fillStyle = 'rgba(52,31,12,.8)'; g.font = '700 34px system-ui, sans-serif'; g.textAlign = 'right'; g.fillText(String(z.points), r[0] + r[2] - 12, r[1] + r[3] - 14);
  });
  const e = g.createLinearGradient(0, 0, w, 0); for (const [s, a] of [[0, 0.35], [0.04, 0], [0.96, 0], [1, 0.35]]) e.addColorStop(s, `rgba(45,25,8,${a})`); g.fillStyle = e; g.fillRect(0, 0, w, h);
});
const eight = (z, k = 1) => { const w = (z.w / 2) * k, h = (z.h / 2) * k, c = CUT - 1; return [[c * w, h], [w, c * h], [w, -c * h], [c * w, -h], [-c * w, -h], [-w, -c * h], [-w, c * h], [-c * w, h]]; };
const octagonMap = () => canvas(720, 912, (g, w, h) => {
  g.fillStyle = '#b48a5a'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 9) { g.fillStyle = `rgba(80,50,20,${0.03 + Math.random() * 0.05})`; g.fillRect(x, 0, 4, h); }
  blotches(g, w, h, 36, '70,42,16', 0.14, 150); grain(g, w, h, 20);
  for (const z of O.zones.slice(0, 2).reverse()) { g.beginPath(); for (const [x, y] of eight(z, w / O.w)) g.lineTo(w / 2 + x, h / 2 - y); g.closePath(); if (z.points === 5) { g.fillStyle = 'rgba(255,240,210,.16)'; g.fill(); } g.strokeStyle = 'rgba(52,31,12,.85)'; g.lineWidth = 4; g.setLineDash([16, 7]); g.stroke(); }
});
function octagonFace() {
  const s = new Shape(); s.setFromPoints(eight(O).map(([x, y]) => ({ x, y }))); const geo = new ShapeGeometry(s), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / O.w + 0.5, p.getY(i) / O.h + 0.5);
  return geo.translate(0, -O.h / 2, 0);
}
/** A falling steel popper: a round head on a tall body, hinged at the foot. */
function popperFace() {
  const s = new Shape(), n = PO.neck / 2, a = Math.asin(n / PL.radius); s.moveTo(-n, 0); s.lineTo(n, 0); s.lineTo(n, PO.foot - Math.cos(a) * PL.radius);
  s.absarc(0, PO.foot, PL.radius, a - Math.PI / 2, Math.PI * 1.5 - a, false); s.lineTo(-n, 0);
  return new ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -0.006);
}
const mark = (inner, outer) => canvas(64, 64, (g) => {
  g.translate(32, 32); g.fillStyle = outer; g.beginPath();
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2, r = 20 + Math.random() * 11; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
  g.fillStyle = inner; g.beginPath(); g.arc(0, 0, 16, 0, 7); g.fill();
});

// ---------- What holds each target up. Parts that move with it go on `mover`, the rest are merged. ----------
const PINE = '#c9a26b';
function hanger(add, { x, y, z }) {
  const rail = CONFIG.range.height - 0.52, top = y + P.h / 2 + 0.02;
  add('#3a3f46', 0.16, 0.09, 0.2, x, rail - 0.05, z - 0.02); add('#59616a', 0.02, rail - top, 0.02, x, (rail + top) / 2, z - 0.02); add('#3a3f46', P.w + 0.04, 0.03, 0.03, x, top, z - 0.005);
  for (const s of [-1, 1]) add('#14171a', 0.035, 0.05, 0.03, x + s * P.w * 0.36, top - 0.02, z + 0.004);
}
function stakes(add, t) {
  const { x, y, z } = t, tall = y + shapeOf(t).h / 2 + 0.16;
  for (const s of [-1, 1]) { add(PINE, 0.035, tall, 0.02, x + s * P.w * 0.41, tall / 2, z - 0.016); add('#22262a', 0.05, 0.12, 0.05, x + s * P.w * 0.41, 0.06, z - 0.016); add('#22262a', 0.04, 0.03, 0.5, x + s * P.w * 0.41, 0.015, z); }
  add('#22262a', P.w, 0.03, 0.03, x, 0.015, z - 0.016);
}
function hinge(add, { x, y, z }) { add('#1b1e22', 0.3, 0.03, 0.34, x, 0.015, z); add('#23272b', 0.2, y - PO.foot + 0.03, 0.05, x, (y - PO.foot + 0.03) / 2, z + 0.03); }
function post(add, { x, y, z, r = PL.radius }) {
  const foot = y - r; add('#2a2e31', 0.05, foot, 0.05, x, foot / 2, z - 0.01); add('#8c3529', 0.12, 0.05, 0.07, x, foot - 0.02, z); add('#1b1e22', 0.4, 0.03, 0.4, x, 0.015, z);
}
function track(add, { x, y, z, motion: m }, mover, mat) {
  if (m.type === 'slide') {
    const w = m.reach * 2 + P.w; for (const k of [0.09, 0.2]) add('#3b4146', w, 0.04, 0.04, x, k, z - 0.05);
    for (const s of [-1, 1]) add('#23272b', 0.08, 0.26, 0.5, x + (s * w) / 2, 0.13, z - 0.05);
    mover.add(merged([-1, 1].map((s) => box(PINE, 0.035, y + 0.2, 0.02, s * P.w * 0.41, (0.35 - y) / 2 + 0.05, -0.016)), mat));
  } else {
    const hub = y - m.arm; add('#22262a', 0.07, hub, 0.07, x, hub / 2, z - 0.05); add('#22262a', 0.9, 0.04, 0.08, x, 0.02, z - 0.05); add('#22262a', 0.08, 0.04, 0.8, x, 0.02, z - 0.05);
    mover.add(merged([box(PINE, 0.045, m.arm + P.h / 2, 0.02, 0, (P.h / 2 - m.arm) / 2, -0.018), box('#8c3529', 0.12, 0.12, 0.05, 0, -m.arm, -0.03)], mat));
  }
}

export class Targets extends Group {
  #m = new Matrix4(); #items = []; #at = {};
  constructor() {
    super();
    const flat = { transparent: true, polygonOffset: true, polygonOffsetFactor: -2 };
    this.mat = {
      paper: new MeshBasicMaterial({ map: paperMap(), side: 2 }), noshoot: new MeshBasicMaterial({ map: paperMap(true), side: 2 }), octagon: new MeshBasicMaterial({ map: octagonMap(), side: 2 }), popper: new MeshStandardMaterial({ color: 0xd97a1e, roughness: 0.55, metalness: 0.15 }), back: new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }),
      plate: new MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.42, metalness: 0.25 }),
      hole: new MeshBasicMaterial({ ...flat, map: mark('#050505', 'rgba(60,40,22,.75)') }), splat: new MeshBasicMaterial({ ...flat, map: mark('#5b5e63', 'rgba(70,73,78,.6)') }),
    };
    this.geo = { octagon: octagonFace(), popper: popperFace(), paper: new PlaneGeometry(P.w, P.h).translate(0, -P.h / 2, 0), plate: new CylinderGeometry(PL.radius, PL.radius, 0.012, 40).rotateX(Math.PI / 2).translate(0, PL.radius, 0), hole: new CircleGeometry(0.0085, 14), splat: new CircleGeometry(0.02, 14) };
  }
  set({ drill, targets, venue }) {
    for (const o of this.#items) o.marks.dispose();
    this.frame?.geometry.dispose(); this.clear();
    const parts = [], add = (...a) => parts.push(box(...a)), rack = drill.id === 'plates', carrier = venue === 'indoor' && !drill.stage;
    this.#items = targets.map((t) => {
      const steel = t.kind === 'plate', size = steel ? (t.r ?? PL.radius) / PL.radius : 1, look = t.popper ? 'popper' : t.shape ?? t.kind, top = t.popper ? -PO.foot : steel ? -PL.radius * size : shapeOf(t).h / 2, mover = new Group(), pivot = new Group(); // paper hangs from its top, steel falls from its foot
      const marks = new InstancedMesh(steel ? this.geo.splat : this.geo.hole, steel ? this.mat.splat : this.mat.hole, MARKS); marks.count = 0; marks.frustumCulled = false;
      const face = new Mesh(this.geo[look] ?? this.geo.paper, this.mat[look]); face.scale.set(size, size, 1); face.castShadow = !t.motion;
      pivot.position.y = top; pivot.add(face, marks); mover.add(pivot); mover.position.set(t.x, t.y, t.z); this.add(mover);
      if (!rack) (t.popper ? hinge : steel ? post : carrier ? hanger : t.motion ? track : stakes)(add, t, mover, this.mat.back);
      return { t, mover, pivot, marks, y0: top, angle: 0, speed: 0, down: false };
    });
    if (rack) {
      const w = 1.8, y = targets[0].y - PL.radius - 0.09, { z } = targets[0];
      for (const t of targets) add('#7a2f25', 0.05, 0.05, 0.05, t.x, y + 0.06, z);
      add('#8c3529', w, 0.09, 0.08, 0, y, z); add('#1b1e22', w + 0.1, 0.05, 0.5, 0, 0.03, z);
      for (const x of [-0.8, 0.8]) add('#6e2a21', 0.08, y, 0.08, x, y / 2, z);
    }
    if (parts.length) { this.frame = merged(parts, this.mat.back); this.frame.castShadow = true; this.add(this.frame); }
  }
  hit({ target, x, y }, falls) {
    const o = this.#items[target], i = o.marks.count % MARKS;
    if (o.marks.count < MARKS) o.marks.count++;
    o.marks.setMatrixAt(o.next = ((o.next ?? -1) + 1) % MARKS, this.#m.makeRotationZ(i * 2.4).setPosition(x, y - o.y0, 0.0075)); o.marks.instanceMatrix.needsUpdate = true;
    if (falls) o.down = true; else if (o.t.kind !== 'plate') o.speed -= F.paperKick * (0.4 + (P.h / 2 - y) / P.h);
  }
  reset() { for (const o of this.#items) { o.marks.count = 0; o.next = -1; o.down = false; } }
  update(dt, now) {
    for (const o of this.#items) {
      if (o.t.motion) { const p = place(o.t, now, this.#at); o.mover.position.x = p.x; o.mover.position.y = p.y; o.mover.rotation.z = p.a; }
      const steel = o.t.kind === 'plate';
      if (steel) o.angle = MathUtils.damp(o.angle, o.down ? -1.45 : 0, F.plateFall, dt);
      else { o.speed += (-F.paperSpring * o.angle - F.paperDamping * o.speed) * dt; o.angle += o.speed * dt; }
      o.pivot.rotation.x = steel ? o.angle : -o.angle;
    }
  }
}
