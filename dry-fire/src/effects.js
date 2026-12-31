// Short-lived shot effects. Every pool is a fixed size, so nothing is created while you play.
import { AdditiveBlending, BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Euler, Vector3 } from 'three';
import { CONFIG } from './config.js';
import { canvas } from './draw.js';

const F = CONFIG.feel, rnd = (n) => (Math.random() - 0.5) * 2 * n;
const TINT = { paper: new Color(0xc89b62), noshoot: new Color(0xe8e8e2), plate: new Color(0xffc56b), wall: new Color(0x6b6f68), ground: new Color(0xb58a55) };

class Pool extends InstancedMesh {
  #next = 0; #m = new Matrix4(); #e = new Euler(); #q = new Quaternion(); #s = new Vector3();
  constructor(geometry, material, { count, life, gravity, floor = -9, bounce = 0, shrink = false }) {
    super(geometry, material, count); Object.assign(this, { life, gravity, floor, bounce, shrink }); this.frustumCulled = false; this.visible = false;
    this.items = Array.from({ length: count }, () => ({ p: new Vector3(), v: new Vector3(), spin: 0, age: 1e9 }));
    for (let i = 0; i < count; i++) this.setColorAt(i, new Color(1, 1, 1));
  }
  spawn(at, colour) {
    const i = this.#next++ % this.items.length, o = this.items[i];
    o.p.copy(at); o.age = 0; o.spin = rnd(28); this.visible = true;
    if (colour) { this.setColorAt(i, colour); this.instanceColor.needsUpdate = true; }
    return o.v;
  }
  update(dt) {
    if (!this.visible) return;
    let alive = false;
    this.items.forEach((o, i) => {
      o.age += dt * 1000; const left = 1 - o.age / this.life;
      if (left > 0) {
        alive = true; o.v.y -= this.gravity * dt; o.p.addScaledVector(o.v, dt);
        if (o.p.y < this.floor && o.v.y < 0) { o.p.y = this.floor; o.v.y *= -this.bounce; o.v.x *= 0.6; o.v.z *= 0.6; }
      }
      const s = left <= 0 ? 0 : this.shrink ? left : Math.min(1, left * 6);
      this.setMatrixAt(i, this.#m.compose(o.p, this.#q.setFromEuler(this.#e.set(o.age * 0.001 * o.spin, o.age * 0.0007 * o.spin, 0)), this.#s.setScalar(s)));
    });
    this.instanceMatrix.needsUpdate = true; this.visible = alive;
  }
}

export class Effects extends Group {
  #flashAge = 1e9; #puffs; #next = 0; #at = new Vector3();
  constructor(gun) {
    super(); this.gun = gun;
    this.brass = new Pool(new CylinderGeometry(0.0048, 0.0048, 0.019, 10), new MeshStandardMaterial({ color: 0xd9a441, metalness: 0.9, roughness: 0.25 }), { ...F.brass, floor: 0.006 });
    this.debris = new Pool(new BoxGeometry(0.009, 0.009, 0.002), new MeshBasicMaterial({ toneMapped: false }), { ...F.debris, gravity: 5, shrink: true });
    const star = canvas(128, 128, (g) => {
      g.translate(64, 64); const s = g.createRadialGradient(0, 0, 0, 0, 0, 62); s.addColorStop(0, '#fff'); s.addColorStop(0.25, '#ffdf9a'); s.addColorStop(0.6, '#c2601a'); s.addColorStop(1, '#000'); g.fillStyle = s;
      g.beginPath(); for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, r = i % 2 ? 22 : 44 + Math.random() * 18; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
    });
    this.flash = new Mesh(new PlaneGeometry(0.15, 0.15), new MeshBasicMaterial({ map: star, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false })); this.flash.visible = false;
    const puff = canvas(64, 64, (g) => { const s = g.createRadialGradient(32, 32, 0, 32, 32, 32); s.addColorStop(0, 'rgba(210,212,215,.9)'); s.addColorStop(1, 'rgba(210,212,215,0)'); g.fillStyle = s; g.fillRect(0, 0, 64, 64); });
    const quad = new PlaneGeometry(1, 1);
    this.#puffs = Array.from({ length: F.smoke.count }, () => { const m = new Mesh(quad, new MeshBasicMaterial({ map: puff, transparent: true, depthWrite: false })); m.visible = false; m.userData = { age: 1e9, v: new Vector3() }; return m; });
    this.add(this.brass, this.debris, this.flash, ...this.#puffs);
  }
  shot(dir) {
    const at = this.#at, [r, u, b] = F.brass.speed;
    this.brass.spawn(this.gun.point('port', at)).set(r + rnd(0.3), u + rnd(0.3), b + rnd(0.2)).applyQuaternion(this.gun.quaternion);
    this.gun.point('muzzle', at); this.flash.position.copy(at).addScaledVector(dir, 0.03); this.flash.rotation.z = rnd(Math.PI); this.flash.visible = true; this.#flashAge = 0;
    this.#puff(at.addScaledVector(dir, 0.05), 1).copy(dir).multiplyScalar(0.5).y += 0.12;
  }
  #puff(at, size) {
    const p = this.#puffs[this.#next++ % this.#puffs.length]; p.visible = true; p.position.copy(at); p.userData.age = 0; p.userData.size = size;
    return p.userData.v.set(0, 0.4, 0);
  }
  impact(at, kind) { if (kind === 'ground') this.#puff(at, 3); for (let i = 0; i < F.debris[kind]; i++) this.debris.spawn(at, TINT[kind]).set(rnd(F.debris.speed), rnd(F.debris.speed), Math.random() * F.debris.speed); }
  update(dt, eye) {
    this.brass.update(dt); this.debris.update(dt);
    if (this.flash.visible) { this.#flashAge += dt * 1000; const z = this.flash.rotation.z; this.flash.lookAt(eye); this.flash.rotateZ(z); this.flash.visible = this.#flashAge < F.flash; }
    for (const p of this.#puffs) if (p.visible) {
      const d = p.userData, k = (d.age += dt * 1000) / F.smoke.life;
      p.position.addScaledVector(d.v, dt); d.v.multiplyScalar(Math.exp(-3 * dt)); p.lookAt(eye); p.scale.setScalar(d.size * F.smoke.size * (0.4 + k * 1.6)); p.material.opacity = F.smoke.opacity * (1 - k); p.visible = k < 1;
    }
  }
}
