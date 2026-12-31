// Paper and steel targets, and how they react to being hit.
import { CircleGeometry, Group, InstancedMesh, Matrix4, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, CylinderGeometry } from 'three';
import { CONFIG } from './config.js';
import { blotches, box, canvas, grain, merged } from './draw.js';
import { place } from './rules.js';

const { paper: P, plate: PL, feel: F } = CONFIG, MARKS = 60;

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
function stakes(add, { x, y, z }) {
  const tall = y + P.h / 2 + 0.16;
  for (const s of [-1, 1]) { add(PINE, 0.035, tall, 0.02, x + s * P.w * 0.41, tall / 2, z - 0.016); add('#22262a', 0.05, 0.12, 0.05, x + s * P.w * 0.41, 0.06, z - 0.016); add('#22262a', 0.04, 0.03, 0.5, x + s * P.w * 0.41, 0.015, z); }
  add('#22262a', P.w, 0.03, 0.03, x, 0.015, z - 0.016);
}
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
      paper: new MeshBasicMaterial({ map: paperMap(), side: 2 }), noshoot: new MeshBasicMaterial({ map: paperMap(true), side: 2 }), back: new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }),
      plate: new MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.42, metalness: 0.25 }),
      hole: new MeshBasicMaterial({ ...flat, map: mark('#050505', 'rgba(60,40,22,.75)') }), splat: new MeshBasicMaterial({ ...flat, map: mark('#5b5e63', 'rgba(70,73,78,.6)') }),
    };
    this.geo = { paper: new PlaneGeometry(P.w, P.h).translate(0, -P.h / 2, 0), plate: new CylinderGeometry(PL.radius, PL.radius, 0.012, 40).rotateX(Math.PI / 2).translate(0, PL.radius, 0), hole: new CircleGeometry(0.0085, 14), splat: new CircleGeometry(0.02, 14) };
  }
  set({ drill, targets, venue }) {
    for (const o of this.#items) o.marks.dispose();
    this.frame?.geometry.dispose(); this.clear();
    const parts = [], add = (...a) => parts.push(box(...a)), rack = drill.id === 'plates', carrier = venue === 'indoor' && !drill.stage;
    this.#items = targets.map((t) => {
      const steel = t.kind === 'plate', size = steel ? (t.r ?? PL.radius) / PL.radius : 1, top = steel ? -PL.radius * size : P.h / 2, mover = new Group(), pivot = new Group(); // paper hangs from its top, steel falls from its foot
      const marks = new InstancedMesh(steel ? this.geo.splat : this.geo.hole, steel ? this.mat.splat : this.mat.hole, MARKS); marks.count = 0; marks.frustumCulled = false;
      const face = new Mesh(steel ? this.geo.plate : this.geo.paper, this.mat[t.kind]); face.scale.set(size, size, 1); face.castShadow = !t.motion;
      pivot.position.y = top; pivot.add(face, marks); mover.add(pivot); mover.position.set(t.x, t.y, t.z); this.add(mover);
      if (!rack) (steel ? post : carrier ? hanger : t.motion ? track : stakes)(add, t, mover, this.mat.back);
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
