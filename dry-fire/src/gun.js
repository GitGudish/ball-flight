// The pistol: how it looks, where its sights are and where its shots go. The palm is the origin and the barrel points along -Z.
import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, MathUtils, PlaneGeometry, Matrix3, Shape, ShapeGeometry, ShaderMaterial, Vector3 } from 'three';
import { CONFIG } from './config.js';
import { Hands } from './hands.js';
import { box, canvas, grain, merged, profile, tint } from './draw.js';

const F = CONFIG.feel, BORE = 0.055, MUZZLE = -0.151, IRON = BORE + 0.021, DOT = BORE + 0.036, HX = Math.PI / 2;
const GRIP = [[-0.012, 0.018], [0.013, -0.066], [0.058, -0.054], [0.039, 0.002], [0.037, 0.02]];
const tube = (colour, r, len, x, y, z) => tint(new CylinderGeometry(r, r, len, 20).rotateX(HX).translate(x, y, z), colour);

function slideParts() {
  const steel = '#9a7c58', dark = '#15171a', lo = 0.0425, hi = 0.0685, parts = [
    profile(steel, [[0.036, lo], [-0.150, lo], [-0.151, 0.056], [-0.144, hi], [0.033, hi], [0.036, 0.064]], 0.0265, { bevel: 0.0022 }),
    tint(new BoxGeometry(0.0125, 0.0105, 0.034).translate(0.0077, 0.0637, -0.036), '#b9a06a'),   // barrel hood, seen through the port
    box(dark, 0.0004, 0.0125, 0.040, 0.01335, 0.0625, -0.036),
    tube('#9aa0a6', 0.0066, 0.004, 0, BORE, -0.1505), tube('#020202', 0.0046, 0.0045, 0, BORE, -0.1507), tube('#22262b', 0.0032, 0.003, 0, 0.0452, -0.1505),
    box(dark, 0.0275, 0.0012, 0.17, 0, 0.0475, -0.058),
    box('#0e1012', 0.0165, 0.0185, 0.003, 0, 0.0545, 0.0372), box('#1d2124', 0.0125, 0.0145, 0.0035, 0, 0.0555, 0.0374), // back plate
  ];
  for (let i = 0; i < 7; i++) parts.push(box(dark, 0.0269, 0.018, 0.0017, 0, 0.0565, 0.027 - i * 0.0042, 0.16));
  for (let i = 0; i < 5; i++) parts.push(box(dark, 0.0269, 0.018, 0.0017, 0, 0.0565, -0.118 - i * 0.0042, 0.16));
  return parts;
}
function frameParts() {
  const body = '#25282c', dark = '#121416', bits = [
    profile(body, [[-0.136, 0.0415], [-0.136, 0.031], [-0.130, 0.028], [-0.064, 0.027], [-0.02, 0.024], ...GRIP.slice(0, 4), [0.041, 0.022], [0.053, 0.033], [0.050, 0.038], [0.036, 0.0415]], 0.0255, { bevel: 0.0028 }),
    profile(body, [[-0.068, 0.030], [-0.070, 0.004], [-0.063, -0.004], [-0.022, -0.005], [-0.008, 0.004], [-0.010, 0.030]], 0.0095, { bevel: 0.001, hole: [[-0.063, 0.027], [-0.065, 0.006], [-0.060, 0.001], [-0.024, 0], [-0.014, 0.008], [-0.016, 0.027]] }),
    box('#50555b', 0.0275, 0.0055, 0.011, 0, 0.0355, -0.052), box('#50555b', 0.0275, 0.004, 0.024, 0, 0.0395, -0.012), // controls
    box('#3a3e43', 0.0282, 0.007, 0.007, 0, 0.012, -0.004),
  ];
  for (let i = 0; i < 3; i++) bits.push(box(dark, 0.0262, 0.004, 0.0045, 0, 0.0285, -0.122 + i * 0.012));
  return bits;
}
const metal = () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.55 });
const black = () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.1, envMapIntensity: 0.35 });
/** The magazine slides along the grip's slope. Its base plate shows below the grip, and the rest only during a reload. */
const magazine = () => merged([profile('#202326', [[-0.004, 0.012], [0.017, -0.064], [0.054, -0.054], [0.032, 0.012]], 0.019, { bevel: 0.001 }), profile('#121416', [[0.008, -0.064], [0.010, -0.074], [0.064, -0.060], [0.061, -0.051]], 0.0285, { bevel: 0.0015 }), tube('#c9973f', 0.0045, 0.022, 0, 0.0145, 0.013)], metal());
const glow = (r, x, y, z, colour) => new Mesh(new CircleGeometry(r, 16).translate(x, y, z), new MeshBasicMaterial({ color: colour, toneMapped: false }));

export class Gun extends Group {
  #age = 1e9; #kick = 0; #locked = false; #reload = null; #o = new Vector3(); #d = new Vector3();
  constructor() {
    super();
    this.body = new Group(); this.slide = new Group(); this.add(this.body); this.body.add(this.slide);
    this.body.add(merged(frameParts(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 })));
    this.slide.add(merged(slideParts(), metal()));

    // Moulded texture on both sides of the grip
    const bumps = canvas(128, 128, (g) => { g.fillStyle = '#777'; g.fillRect(0, 0, 128, 128); for (let y = 0; y < 128; y += 16) for (let x = 0; x < 128; x += 16) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 8, y + 8, 5, 0, 7); g.fill(); } grain(g, 128, 128, 40); }, { repeat: true, data: true });
    bumps.repeat.set(70, 70);
    const inset = new Shape(); inset.setFromPoints([[-0.005, 0.008], [0.0155, -0.060], [0.052, -0.050], [0.035, -0.002]].map(([x, y]) => ({ x, y })));
    const skin = new MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.9, bumpMap: bumps, bumpScale: 2, side: 2 });
    for (const x of [-0.01285, 0.01285]) this.body.add(new Mesh(new ShapeGeometry(inset).rotateY(-HX).translate(x, 0, 0), skin));

    this.trigger = merged([profile('#6a7077', [[-0.036, 0.027], [-0.041, 0.016], [-0.045, 0.005], [-0.041, 0.005], [-0.036, 0.015], [-0.029, 0.027]], 0.007, { bevel: 0.0008 })], metal()); this.body.add(this.trigger);

    this.mag = magazine(); this.hands = new Hands(); this.body.add(this.mag, this.hands);

    // The tops of all three sight posts sit level at IRON, so a level picture points where the bullet goes.
    this.irons = new Group(); this.slide.add(this.irons);
    const post = (w, d, x, z) => box('#0b0c0d', w, 0.009, d, x, IRON - 0.0045, z);
    this.irons.add(merged([post(0.0032, 0.005, 0, -0.14), post(0.0075, 0.006, -0.0058, 0.027), post(0.0075, 0.006, 0.0058, 0.027), box('#0b0c0d', 0.0191, 0.0035, 0.009, 0, 0.0695, 0.0255)], black()),
      glow(0.0011, 0, IRON - 0.0021, -0.1374, 0x6dff5a), glow(0.0008, -0.0052, IRON - 0.0026, 0.0301, 0xcfd6dc), glow(0.0008, 0.0052, IRON - 0.0026, 0.0301, 0xcfd6dc));

    this.optic = new Group(); this.slide.add(this.optic);
    const hood = profile('#1a1c1f', [[-0.0155, -0.0165], [-0.0155, 0.010], [-0.0125, 0.0135], [0.0125, 0.0135], [0.0155, 0.010], [0.0155, -0.0165]], 0.009, { bevel: 0.0008, hole: [[-0.0125, -0.0115], [-0.0125, 0.0085], [-0.0108, 0.0108], [0.0108, 0.0108], [0.0125, 0.0085], [0.0125, -0.0115]] });
    this.optic.add(merged([hood.rotateY(HX).translate(0, DOT, 0), profile('#1a1c1f', [[0.036, 0.0685], [0.034, 0.0755], [-0.006, 0.0775], [-0.008, 0.0685]], 0.029, { bevel: 0.001 }),
      box('#7a8087', 0.0302, 0.0035, 0.0035, 0, 0.0725, 0.022), box('#7a8087', 0.0302, 0.0035, 0.0035, 0, 0.0725, 0.010)], black()));
    // A real red dot looks infinitely far away. Drawing it by view direction gets that right for each eye.
    this.glass = new Mesh(new PlaneGeometry(0.025, 0.022), new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { toGun: { value: new Matrix3() } },
      vertexShader: 'varying vec3 w; varying vec2 v; void main(){ v = uv; vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `uniform mat3 toGun; varying vec3 w; varying vec2 v;
        void main(){ vec3 d = toGun * normalize(w - cameraPosition); float a = d.z < 0. ? length(d.xy) : 1.;
          float k = 1. - smoothstep(.0009, .0016, a), halo = .3 * exp(-a * a / .000012);
          vec3 coat = mix(mix(vec3(.1,.42,.32), vec3(.16,.5,.42), v.y), vec3(.95,.45,.15), smoothstep(.9, .97, v.y) * .8); gl_FragColor = vec4(mix(coat, vec3(1.,.13,.08), max(k, halo)), max(.16, max(k, halo))); }`,
    }));
    this.glass.position.set(0, DOT, 0); this.optic.add(this.glass);
    this.setSight('irons');
  }
  setSight(kind) { this.optic.visible = kind === 'dot'; this.irons.visible = !this.optic.visible; this.sightHeight = this.optic.visible ? DOT : IRON; }
  /** The bullet's path, from the muzzle to where the sights point at the zero distance. The visual kick never affects it. */
  ray() {
    this.updateMatrixWorld();
    const origin = this.localToWorld(this.#o.set(0, BORE, MUZZLE));
    return { origin, dir: this.localToWorld(this.#d.set(0, this.sightHeight, -CONFIG.gun.zero)).sub(origin).normalize() };
  }
  /** A point on the gun, in the world: 'muzzle' or 'port'. */
  point(name, out) { return this.localToWorld(name === 'port' ? out.set(0.012, 0.064, -0.036) : out.set(0, BORE, MUZZLE)); }
  fire(lock) { this.#age = 0; this.#kick = F.kick; this.#locked = lock; }
  /** Drop the magazine and bring up a new one. */
  reload(ms) { this.#reload = { age: 0, ms }; }
  unlock() { this.#locked = false; this.#reload = null; }
  update(dt, pull, hold) {
    this.#age += dt * 1000;
    const p = Math.min(1, this.#age / CONFIG.gun.cycle), back = this.#locked && p > 0.5 ? 0.85 : Math.sin(p * Math.PI);
    this.slide.position.z = p < 1 || this.#locked ? F.slideTravel * back : MathUtils.damp(this.slide.position.z, 0, 60, dt);
    this.#kick = MathUtils.damp(this.#kick, 0, F.kickDecay, dt); this.body.rotation.x = this.#kick; this.body.position.z = (this.#kick / F.kick) * F.push;
    let out = 0, carry = 0; // how far the magazine is out, and the support hand with it
    if (this.#reload) { const k = Math.min(1, (this.#reload.age += dt * 1000) / this.#reload.ms); out = k < 0.35 ? (k / 0.35) ** 2 : 1 - MathUtils.smoothstep(k, 0.45, 0.95); carry = k < 0.35 ? k / 0.35 : out; }
    this.mag.position.set(0, -0.23 * out, 0.068 * out); this.hands.update(dt, { ...hold, carry });
    this.trigger.position.z = F.triggerTravel * pull;
    this.glass.material.uniforms.toGun.value.setFromMatrix4(this.matrixWorld).transpose();
  }
}
