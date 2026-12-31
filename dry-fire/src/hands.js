// Gloved hands and sleeves. The arms point back to where your shoulders should be, so they look right however you hold the gun.
import { CapsuleGeometry, CylinderGeometry, Group, MathUtils, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { CONFIG } from './config.js';
import { merged, tint } from './draw.js';

const H = CONFIG.hands, UP = new Vector3(0, 1, 0), ORIGIN = new Vector3(), KNIT = '#1d1f22', PALM = '#2b2d30', RUBBER = '#0d0e10';
/** A rounded length of finger, thumb or palm between two points. */
function limb(colour, a, b, r) {
  const from = new Vector3(...a), to = new Vector3(...b), d = to.clone().sub(from), len = d.length();
  return tint(new CapsuleGeometry(r, len, 4, 10).applyMatrix4(new Matrix4().compose(from.add(to).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(UP, d.normalize()), new Vector3(1, 1, 1))), colour);
}
const chain = (colour, r, ...pts) => pts.slice(1).map((p, i) => limb(colour, pts[i], p, r * (1 - i * 0.05)));

const WRIST = { main: [0.024, -0.036, 0.094], support: [-0.05, -0.062, 0.07] };
function mainHand() {
  const parts = [...chain(PALM, 0.011, [-0.014, 0.02, 0.05], [0.004, 0.017, 0.056], [0.024, 0.012, 0.046])]; // web of the thumb, high on the back of the grip
  for (let i = 0; i < 4; i++) { const y = 0.013 - i * 0.0185; parts.push(limb(KNIT, [0.029, y, 0.006 + i * 0.006], [0.02 - i * 0.002, -0.014 - i * 0.012, 0.086], 0.0135), limb(RUBBER, [0.0385, y, 0.003 + i * 0.006], [0.037, y - 0.004, 0.018 + i * 0.006], 0.0062)); }
  for (let i = 1; i < 4; i++) { const y = 0.012 - i * 0.0185, z = -0.02 + (0.018 - y) * 0.3; parts.push(...chain(KNIT, 0.0098, [0.03, y, z + 0.018], [0.018, y, z - 0.003], [-0.014, y, z - 0.003], [-0.025, y, z + 0.02])); }
  parts.push(...chain(KNIT, 0.0088, [0.03, 0.015, 0.002], [0.023, 0.019, -0.026], [0.006, 0.0165, -0.046]));   // trigger finger
  parts.push(...chain(PALM, 0.0105, [-0.016, 0.018, 0.046], [-0.026, 0.028, 0.02], [-0.026, 0.0315, -0.01]));    // thumb
  parts.push(limb(PALM, [0.018, -0.026, 0.062], WRIST.main, 0.027));
  return parts;
}
function supportHand() {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const y = -0.002 - i * 0.018, z = -0.033 + (0.018 - y) * 0.3;
    parts.push(limb(KNIT, [-0.036, y, z + 0.03], [-0.047, -0.03 - i * 0.012, 0.058], 0.0135), ...chain(KNIT, 0.0098, [-0.036, y, z + 0.024], [-0.022, y, z], [0.016, y, z], [0.038, y - 0.002, z + 0.026]), limb(RUBBER, [-0.045, y, z + 0.02], [-0.036, y, z + 0.004], 0.006));
  }
  parts.push(...chain(PALM, 0.0105, [-0.036, 0.004, 0.036], [-0.034, 0.02, 0.0], [-0.028, 0.026, -0.04]), limb(PALM, [-0.043, -0.045, 0.045], WRIST.support, 0.027));
  return parts;
}
/** Cuff, watch-width strap and sleeve, one metre long so it can be stretched to the shoulder. */
function sleeve(material) {
  const ring = (colour, r1, r2, from, to) => tint(new CylinderGeometry(r2, r1, to - from, 20, 1).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2), colour); // r1 is the near end
  const cloth = '#26313d';
  return merged([ring(cloth, 0.036, 0.055, 0.07, 1), ring('#1c252e', 0.039, 0.04, 0.05, 0.1), ring('#8b96a0', 0.0372, 0.0405, 0.13, 0.142)], material);
}

export class Hands extends Group {
  #at = new Vector3(); #to = new Vector3(); #m = new Matrix4(); #away = 0;
  constructor() {
    super();
    const glove = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    this.main = new Group(); this.support = new Group(); this.add(this.main, this.support);
    const cuff = (p) => tint(new CylinderGeometry(0.034, 0.031, 0.05, 20).rotateX(Math.PI / 2 - 0.3).translate(p[0], p[1] - 0.004, p[2] + 0.022), RUBBER);
    this.main.add(merged([...mainHand(), cuff(WRIST.main)], glove)); this.support.add(merged([...supportHand(), cuff(WRIST.support)], glove));
    this.arms = [[this.main, WRIST.main, 1], [this.support, WRIST.support, -1]].map(([hand, wrist, side]) => { const arm = new Group(); arm.add(sleeve(glove)); arm.position.set(...wrist); arm.position.z += 0.015; hand.add(arm); return { arm, side }; });
  }
  /** left: the pistol is in the left hand. gripped: the support hand is on the gun. carry: 0 to 1, bringing in a new magazine. */
  update(dt, { eye, yaw, left, gripped, carry }) {
    this.scale.x = left ? -1 : 1;
    this.#away = MathUtils.damp(this.#away, gripped ? 0 : 1, H.settle, dt);
    const drop = Math.max(this.#away, carry ?? 0); this.support.visible = drop < 0.97;
    this.support.position.set(-0.05 * drop, -0.24 * drop, 0.1 * drop);
    this.updateWorldMatrix(true, true);
    for (const { arm, side } of this.arms) {
      const s = (left ? -side : side) * H.shoulder.x;
      this.#to.set(eye.x + s * Math.cos(yaw) + H.shoulder.z * Math.sin(yaw), eye.y - H.shoulder.y, eye.z - s * Math.sin(yaw) + H.shoulder.z * Math.cos(yaw));
      arm.parent.worldToLocal(this.#to); this.#at.copy(this.#to).sub(arm.position);
      const len = this.#at.length(); arm.quaternion.setFromRotationMatrix(this.#m.lookAt(this.#at, ORIGIN, UP)); // +Z runs up the arm
      arm.scale.set(1, 1, MathUtils.clamp(len, 0.2, H.reach));
    }
  }
}
