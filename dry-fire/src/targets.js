// Paper and steel targets, and how they react to being hit.
import { CircleGeometry, Group, InstancedMesh, Matrix4, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, CylinderGeometry } from 'three';
import { CONFIG } from './config.js';
import { blotches, box, canvas, grain, merged } from './draw.js';

const { paper: P, plate: PL, feel: F } = CONFIG, MARKS = 60;

const paperMap = () => canvas(720, 1200, (g, w, h) => {
  const k = w / P.w, at = (z) => [w / 2 - (z.w * k) / 2, h / 2 - (z.y + z.h / 2) * k, z.w * k, z.h * k];
  g.fillStyle = '#b98f5c'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 9) { g.fillStyle = `rgba(80,50,20,${0.03 + Math.random() * 0.05})`; g.fillRect(x, 0, 4, h); } // corrugation
  blotches(g, w, h, 40, '70,42,16', 0.14, 160); grain(g, w, h, 20);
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

export class Targets extends Group {
  #m = new Matrix4(); #items = [];
  constructor() {
    super();
    const flat = { transparent: true, polygonOffset: true, polygonOffsetFactor: -2 };
    this.mat = {
      paper: new MeshBasicMaterial({ map: paperMap(), side: 2 }), back: new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }),
      plate: new MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.42, metalness: 0.25 }),
      hole: new MeshBasicMaterial({ ...flat, map: mark('#050505', 'rgba(60,40,22,.75)') }), splat: new MeshBasicMaterial({ ...flat, map: mark('#5b5e63', 'rgba(70,73,78,.6)') }),
    };
    this.geo = { paper: new PlaneGeometry(P.w, P.h).translate(0, -P.h / 2, 0), plate: new CylinderGeometry(PL.radius, PL.radius, 0.012, 40).rotateX(Math.PI / 2).translate(0, PL.radius, 0), hole: new CircleGeometry(0.0085, 14), splat: new CircleGeometry(0.02, 14) };
  }
  set({ targets, dist }) {
    for (const o of this.#items) o.marks.dispose();
    this.frame?.geometry.dispose(); this.clear();
    const parts = [], H = CONFIG.range.height;
    this.#items = targets.map(({ kind, x, y }) => {
      const steel = kind === 'plate', pivotY = steel ? y - PL.radius : y + P.h / 2, pivot = new Group(); // paper hangs from its top, steel falls from its foot
      const marks = new InstancedMesh(steel ? this.geo.splat : this.geo.hole, steel ? this.mat.splat : this.mat.hole, MARKS); marks.count = 0; marks.frustumCulled = false;
      pivot.position.set(x, pivotY, 0); pivot.add(new Mesh(steel ? this.geo.plate : this.geo.paper, steel ? this.mat.plate : this.mat.paper), marks); this.add(pivot);
      if (steel) parts.push(box('#7a2f25', 0.05, 0.05, 0.05, x, pivotY - 0.03, 0));
      else {
        const rail = H - 0.52, top = pivotY + 0.02;
        parts.push(box('#3a3f46', 0.16, 0.09, 0.2, x, rail - 0.05, -0.02), box('#59616a', 0.02, rail - top, 0.02, x, (rail + top) / 2, -0.02), box('#3a3f46', P.w + 0.04, 0.03, 0.03, x, top, -0.005));
        for (const s of [-1, 1]) parts.push(box('#14171a', 0.035, 0.05, 0.03, x + s * P.w * 0.36, top - 0.02, 0.004));
      }
      return { kind, pivot, marks, y0: pivotY - y, angle: 0, speed: 0, down: false };
    });
    if (targets[0].kind === 'plate') {
      const w = 1.8, y = targets[0].y - PL.radius - 0.09;
      parts.push(box('#8c3529', w, 0.09, 0.08, 0, y, 0), box('#1b1e22', w + 0.1, 0.05, 0.5, 0, 0.03, 0));
      for (const x of [-0.8, 0.8]) parts.push(box('#6e2a21', 0.08, y, 0.08, x, y / 2, 0));
    }
    this.add(this.frame = merged(parts, this.mat.back));
    this.position.z = -dist;
  }
  hit({ target, x, y }, falls) {
    const o = this.#items[target], i = o.marks.count % MARKS;
    if (o.marks.count < MARKS) o.marks.count++;
    o.marks.setMatrixAt(o.next = ((o.next ?? -1) + 1) % MARKS, this.#m.makeRotationZ(i * 2.4).setPosition(x, y - o.y0, 0.0075)); o.marks.instanceMatrix.needsUpdate = true;
    if (falls) o.down = true; else if (o.kind === 'paper') o.speed -= F.paperKick * (0.4 + (P.h / 2 - y) / P.h);
  }
  reset() { for (const o of this.#items) { o.marks.count = 0; o.next = -1; o.down = false; } }
  update(dt) {
    for (const o of this.#items) {
      if (o.kind === 'plate') o.angle = MathUtils.damp(o.angle, o.down ? -1.45 : 0, F.plateFall, dt);
      else { o.speed += (-F.paperSpring * o.angle - F.paperDamping * o.speed) * dt; o.angle += o.speed * dt; }
      o.pivot.rotation.x = o.kind === 'plate' ? o.angle : -o.angle;
    }
  }
}
