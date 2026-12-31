// The walls, fault lines, start box and barrels of a movement stage, built from its description in stages.js.
import { CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, mergeGeometries } from 'three';
import { CONFIG } from './config.js';
import { box, canvas, grain, merged, tint } from './draw.js';
import { solids } from './rules.js';

const netMap = () => canvas(256, 256, (g) => { // garden netting: thin black cord with see-through gaps
  g.fillStyle = 'rgba(20,22,22,.02)'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#141616'; g.lineWidth = 7;
  for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
}, { repeat: true });
const STEEL = '#1b2021', RED = '#c8402c', WOOD = '#b79a73', POST = 0.06;
const clothMap = () => canvas(256, 256, (g, w, h) => {
  g.fillStyle = '#4c5550'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 8) { g.fillStyle = 'rgba(15,22,20,.4)'; g.fillRect(i, 0, 3, h); g.fillStyle = 'rgba(170,190,175,.1)'; g.fillRect(0, i, w, 3); }
  const s = g.createLinearGradient(0, 0, w, 0); for (let i = 0; i <= 8; i++) s.addColorStop(i / 8, i % 2 ? 'rgba(0,0,0,.1)' : 'rgba(255,255,255,.05)'); g.fillStyle = s; g.fillRect(0, 0, w, h); grain(g, w, h, 18);
}, { repeat: true });

export class Props extends Group {
  #cloth = new MeshLambertMaterial({ map: clothMap(), side: DoubleSide }); #net = new MeshBasicMaterial({ map: netMap(), side: DoubleSide, alphaTest: 0.35 }); #solid = new MeshLambertMaterial({ vertexColors: true });
  set({ area, walls = [], barrels = [] }) {
    for (const m of this.children) m.geometry.dispose();
    this.clear(); if (!area) return;
    const parts = [], cloth = [], net = [], add = (...a) => parts.push(box(...a)), { x: [l, r], z: [f, b] } = area, R = CONFIG.run.startRadius * 0.6;
    for (const z of [f, b]) add(RED, r - l + 0.05, 0.05, 0.05, (l + r) / 2, 0.025, z);
    for (const x of [l, r]) add(RED, 0.05, 0.05, b - f, x, 0.025, (f + b) / 2);
    for (const s of [-1, 1]) { add('#f2efe4', R * 2, 0.012, 0.05, 0, 0.008, s * R); add('#f2efe4', 0.05, 0.012, R * 2, s * R, 0.008, 0); }
    for (const w of walls) {
      const from = parts.length, skins = [], ports = w.ports ?? [], half = w.w / 2;
      if (w.skin === 'slats') for (let y = 0.22; y < w.h - 0.05; y += 0.15) add('#23282a', w.w, 0.085, 0.03, 0, y, 0);
      else for (const s of solids(w)) {
        const geo = new PlaneGeometry(s.w, s.h).translate(s.x, s.y, 0), uv = geo.attributes.uv, p = geo.attributes.position, k = w.skin === 'mesh' ? 2.5 : 1;
        for (let i = 0; i < 4; i++) uv.setXY(i, p.getX(i) * k, p.getY(i) * k); skins.push(geo);
      }
      const n = Math.max(1, Math.round(w.w / 1.75));
      for (let i = 0; i <= n; i++) { const x = -half + (w.w * i) / n; if (!ports.some((q) => Math.abs(q.x - x) < q.w / 2 + POST)) add(STEEL, POST, w.h + 0.12, POST, x, w.h / 2 + 0.03, 0); add(STEEL, POST, 0.05, 0.9, x, 0.03, 0); }
      for (const y of [0.12, w.h]) add(STEEL, w.w + POST, POST, POST, 0, y, 0);
      for (const q of ports) {
        const c = q.wood ? WOOD : STEEL, t = 0.07; // the frame sits outside the opening, so what you see through is what bullets fit through
        for (const s of [-1, 1]) { add(c, q.w + t * 2, t, 0.09, q.x, q.y + s * (q.h + t) / 2, 0); add(c, t, q.h, 0.09, q.x + s * (q.w + t) / 2, q.y, 0); }
        if (q.wood) for (let y = 0.24, i = 0; y < w.h - 0.05; y += 0.125, i++) { // pallet slats around the opening
          if (Math.abs(y - q.y) < q.h / 2 + t + 0.055) { for (const s of [-1, 1]) add(i % 2 ? '#a58a65' : WOOD, 0.17, 0.095, 0.025, q.x + s * (q.w / 2 + t + 0.085), y, 0.045); }
          else add(i % 3 ? WOOD : '#9c815d', q.w + t * 2 + 0.34, 0.095, 0.025, q.x, y, 0.045);
        }
      }
      for (const geo of [...parts.slice(from), ...skins]) geo.rotateY(((w.turn ?? 0) * Math.PI) / 180).translate(w.x, 0, w.z);
      (w.skin === 'mesh' ? net : cloth).push(...skins);
    }
    for (const [i, [x, z]] of barrels.entries()) {
      const drum = (colour, rad, tall, y) => parts.push(tint(new CylinderGeometry(rad, rad, tall, 24).translate(x, y, z), colour)), colour = i % 2 ? '#d8d6cc' : '#3a5f78';
      drum(colour, 0.29, 0.88, 0.44); for (const y of [0.03, 0.3, 0.6, 0.87]) drum(i % 2 ? '#bdbab0' : '#2f4e63', 0.305, 0.035, y);
    }
    this.add(merged(parts, this.#solid)); if (cloth.length) this.add(new Mesh(mergeGeometries(cloth), this.#cloth)); if (net.length) this.add(new Mesh(mergeGeometries(net), this.#net));
    for (const m of this.children) { m.receiveShadow = true; m.castShadow = m.material !== this.#net; } // cord that thin only makes a shadow that shimmers
  }
}
