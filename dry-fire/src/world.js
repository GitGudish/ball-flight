import * as THREE from 'three';
import { PAPER, PLATE_R, YARD } from './rules.js';

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function buildRange(scene) {
  scene.background = new THREE.Color(0x101316);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x60646a, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(1, 3, 2); scene.add(sun);
  const LEN = 32, W = 7, H = 3.2, mid = -LEN / 2 + 3;
  const plane = (w, h, color, pos, rx, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ color }));
    m.position.set(...pos); m.rotation.set(rx, ry, 0); scene.add(m); return m;
  };
  plane(W, LEN, 0x6d7074, [0, 0, mid], -Math.PI / 2, 0);
  plane(W, LEN, 0x3a3e43, [0, H, mid], Math.PI / 2, 0);
  plane(LEN, H, 0x59616a, [-W / 2, H / 2, mid], 0, Math.PI / 2);
  plane(LEN, H, 0x59616a, [W / 2, H / 2, mid], 0, -Math.PI / 2);
  plane(W, H, 0x34302c, [0, H / 2, mid - LEN / 2], 0, 0);
  plane(W, H, 0x4a5058, [0, H / 2, mid + LEN / 2], 0, Math.PI);
  const lamp = new THREE.MeshBasicMaterial({ color: 0xf4f6ff });
  for (let z = -1; z > -28; z -= 4) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.22), lamp); m.position.set(0, H - 0.03, z); scene.add(m);
  }
  for (const yd of [3, 5, 7, 10, 15, 25]) {
    const line = plane(W, 0.04, 0xd8b13c, [0, 0.004, -yd * YARD], -Math.PI / 2, 0); line.material.color.multiplyScalar(0.8);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), new THREE.MeshBasicMaterial({ transparent: true, map: canvasTexture(256, 128, (g) => {
      g.fillStyle = '#e8c85a'; g.font = 'bold 84px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(`${yd} yd`, 128, 94);
    }) }));
    label.rotation.x = -Math.PI / 2; label.position.set(-2.2, 0.005, -yd * YARD + 0.22); scene.add(label);
  }
}

let paperMap;
const paperTexture = () => (paperMap ??= canvasTexture(540, 900, (g) => {
  const k = 1200;
  g.fillStyle = '#c9a373'; g.fillRect(0, 0, 540, 900);
  for (const z of [...PAPER.zones].reverse()) {
    const x = 270 - (z.w * k) / 2, y = 450 - (z.y + z.h / 2) * k;
    g.fillStyle = { 5: '#dcbd92', 3: '#d1ae7f', 1: '#c9a373' }[z.points]; g.fillRect(x, y, z.w * k, z.h * k);
    g.strokeStyle = '#6b5234'; g.lineWidth = 3; g.strokeRect(x + 2, y + 2, z.w * k - 4, z.h * k - 4);
  }
}));

export class Targets extends THREE.Group {
  constructor() { super(); this.holes = []; this.items = []; }
  set(list, dist) {
    this.clear(); this.holes = []; this.dist = dist;
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a5c3a });
    this.items = list.map((t) => {
      const hinge = new THREE.Group(), g = new THREE.Group(), plate = t.kind === 'plate';
      const face = plate
        ? new THREE.Mesh(new THREE.CircleGeometry(PLATE_R, 40), new THREE.MeshLambertMaterial({ color: 0xf2f2ee, side: THREE.DoubleSide }))
        : new THREE.Mesh(new THREE.PlaneGeometry(PAPER.w, PAPER.h), new THREE.MeshLambertMaterial({ map: paperTexture() }));
      const foot = plate ? PLATE_R : PAPER.h / 2;
      face.position.y = foot; hinge.add(face); hinge.position.y = -foot; g.add(hinge);
      const h = t.y - foot, leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, h, 0.03), wood);
      leg.position.set(0, -foot - h / 2, -0.03); g.add(leg);
      g.position.set(t.x, t.y, -dist); this.add(g);
      return { hinge, g, down: false };
    });
  }
  hole({ target, x, y }) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.0065, 14), new THREE.MeshBasicMaterial({ color: 0x0b0b0b }));
    m.position.set(x, y, 0.006); this.items[target].g.add(m); this.holes.push(m);
    if (this.holes.length > 100) this.holes.shift().removeFromParent();
  }
  reset() { this.holes.forEach((h) => h.removeFromParent()); this.holes = []; this.items.forEach((i) => { i.down = false; }); }
  animate(dt) {
    for (const i of this.items) i.hinge.rotation.x = THREE.MathUtils.damp(i.hinge.rotation.x, i.down ? -1.5 : 0, 14, dt);
  }
}

/** A flat board you read, and press by aiming at it and pulling the trigger. */
export class Panel extends THREE.Mesh {
  constructor(x) {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    super(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map }));
    this.g = c.getContext('2d'); this.buttons = [];
    this.position.set(x, 1.4, -1.35); this.lookAt(0, 1.4, 0);
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.009, 20), new THREE.MeshBasicMaterial({ color: 0xff5a3c }));
    this.cursor.position.z = 0.004; this.cursor.visible = false; this.add(this.cursor);
  }
  begin(title) {
    const g = this.g; this.buttons = [];
    g.fillStyle = '#171b20'; g.fillRect(0, 0, 1024, 1024);
    this.text(title, 48, 88, 56, '#ffffff', true);
  }
  text(s, x, y, size = 36, color = '#c8d0d8', bold = false, align = 'left') {
    const g = this.g; g.font = `${bold ? '600 ' : ''}${size}px system-ui, sans-serif`; g.textAlign = align; g.fillStyle = color; g.fillText(s, x, y);
  }
  button(label, x, y, w, h, act, on = false) {
    const g = this.g; g.fillStyle = on ? '#e8b73a' : '#2c343d'; g.beginPath(); g.roundRect(x, y, w, h, 14); g.fill();
    this.text(label, x + w / 2, y + h / 2 + 13, 38, on ? '#17130a' : '#ffffff', true, 'center');
    this.buttons.push({ label, x, y, w, h, act });
  }
  done() { this.material.map.needsUpdate = true; }
  /** Point at the panel with a ray. Returns null off the panel, otherwise { button } (which may be undefined). */
  aim(raycaster) {
    const hit = raycaster.intersectObject(this, false)[0];
    this.cursor.visible = !!hit;
    if (!hit) return null;
    const p = this.worldToLocal(hit.point.clone()); this.cursor.position.set(p.x, p.y, 0.004);
    const x = hit.uv.x * 1024, y = (1 - hit.uv.y) * 1024;
    return { button: this.buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) };
  }
}
