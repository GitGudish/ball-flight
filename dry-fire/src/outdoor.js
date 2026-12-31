// The outdoor bay: sand, dirt berms, scrub, a pine treeline and sun. Shadows are drawn once per stage, not every frame.
import {
  BackSide, BufferAttribute, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PMREMGenerator, PlaneGeometry, Quaternion, RepeatWrapping, Scene, SphereGeometry, Vector3, mergeGeometries,
} from 'three';
import { CONFIG, YARD } from './config.js';
import { LAYER, blotches, canvas, grain, layer, seeded } from './draw.js';
import { Weather } from './weather.js';

const BAY = { x: 12, back: -25, front: 14 }, BERM = 5.2, TUFTS = 900, SKY = 120;

const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
const ease = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), u = ease(x - i), v = ease(z - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
/** Ground height. The bay floor is flat, and the berm rises on three sides with lumps along its top. */
function height(x, z) {
  const out = Math.max(Math.abs(x) - BAY.x, BAY.back - z, 0) + (noise(x * 0.5, z * 0.5) - 0.5) * 1.2, rise = z > BAY.front - 8 ? ease((BAY.front - z) / 8) : 1;
  if (out <= 0) return 0;
  return rise * ease(out / 6) * (BERM + (noise(x * 0.45, z * 0.45) - 0.5) * 2 + (noise(x * 1.7, z * 1.7) - 0.5) * 0.7);
}
let sandCanvas; // the same picture on every range, tinted by the ground's own colours
const sandMap = () => (sandCanvas ??= canvas(512, 512, (g, w, h) => {
  g.fillStyle = '#d6d2ca'; g.fillRect(0, 0, w, h); blotches(g, w, h, 70, '120,104,88', 0.2, 60); blotches(g, w, h, 50, '255,250,240', 0.3, 50);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${i % 2 ? '84,70,58' : '255,250,240'},${0.15 + Math.random() * 0.3})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2); }
  grain(g, w, h, 34);
}, { repeat: true }));

function terrain(cells, ink) {
  const geo = new PlaneGeometry(90, 80, cells, cells).rotateX(-Math.PI / 2).translate(0, 0, -12), p = geo.attributes.position, uv = geo.attributes.uv, colour = new Float32Array(p.count * 3);
  const sand = new Color(ink.sand), clay = new Color(ink.clay), scrub = new Color(ink.scrub), c = new Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = height(x, z); p.setY(i, y); uv.setXY(i, x / 3, z / 3);
    c.copy(sand).lerp(clay, 0.75 * ease(y / 3) * noise(x * 0.35 + 9, z * 0.35)).lerp(scrub, y > 0.8 ? 0.75 * ease((noise(x * 0.28, z * 0.28 + 40) - 0.52) * 5) : 0.12 * noise(x * 0.4, z * 0.4 + 7));
    c.multiplyScalar(0.86 + noise(x * 0.9, z * 0.9) * 0.24).toArray(colour, i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(colour, 3)); geo.computeVertexNormals();
  const m = new Mesh(geo, new MeshLambertMaterial({ map: sandMap(), vertexColors: true })); m.receiveShadow = true;
  return layer(m, LAYER.ground);
}
/** A ring of painted trees. Each kind gets its own outline: ragged pines, pointed firs, or airy gums with pale trunks. */
function treeline({ kind, ink: [red, green, blue] }, radius, tall, seed, shade) {
  const gum = kind === 'gum', map = canvas(2048, 512, (g, w, h) => {
    const r = seeded(seed), ink = (k) => `rgb(${red * k * shade},${green * k * shade},${blue * k * shade})`;
    g.fillStyle = `rgba(${red},${green},${blue},.02)`; g.fillRect(0, 0, w, h); // tints the clear pixels, so edges don't blend towards black
    const blob = (x, y, q, turn) => { g.beginPath(); for (let j = 0; j < 11; j++) { const t = (j / 11) * Math.PI * 2, d = q * (j % 2 ? 0.62 : 1.1); g.lineTo(x + Math.cos(t + turn) * d * 1.25, y + Math.sin(t + turn) * d); } g.fill(); };
    const fir = (x, top, dark) => { for (let k = 0; k < 13; k++) { const y = top + k * 21, half = 6 + k * 5.2; g.fillStyle = ink(dark * (0.85 + (k % 3) * 0.12)); g.beginPath(); for (const [px, py] of [[0, -14], [1, 20], [0.4, 14], [0, 23], [-0.5, 14], [-1, 19]]) g.lineTo(x + px * half, y + py); g.fill(); } };
    for (let row = 0; row < 3; row++) for (let i = 0; i < (gum ? 24 : 46); i++) {
      const x0 = r() * w, top = 24 + row * 60 + r() * 170, crown = 34 + r() * 34, dark = 0.9 + row * 0.25 + r() * 0.5, clumps = Array.from({ length: gum ? 80 : 34 }, () => [r(), r(), r()]);
      for (const x of [x0 - w, x0, x0 + w]) {
        g.fillStyle = ink(dark * (gum ? 1.5 : 0.8)); g.fillRect(x - 3, top + (gum ? 40 : 0), gum ? 5 : 6, h);
        if (kind === 'fir') { fir(x, top, dark); continue; }
        clumps.forEach(([a, b, c], k) => {
          const t = b * Math.PI * 2, out = Math.sqrt(a); g.fillStyle = ink(dark * (0.8 + c * 0.6));
          if (gum) blob(x + Math.cos(t) * crown * 1.5 * out, top + 62 + Math.sin(t) * 68 * out, 4 + c * 7, k); else blob(x + (b - 0.5) * crown * (0.25 + a * 0.85) * 2, top + a * 190, 9 + c * 13, k);
        });
      }
    }
    g.fillStyle = ink(0.95); if (gum) for (let i = 0; i < 260; i++) blob(r() * w, h - 150 + r() * 40, 12 + r() * 22, i);
    g.fillRect(0, h - (gum ? 140 : 190), w, 190);
  });
  map.wrapS = RepeatWrapping; map.repeat.set(Math.round((radius * 2 * Math.PI) / (tall * 4)), 1);
  return layer(new Mesh(new CylinderGeometry(radius, radius, tall, 48, 1, true).translate(0, tall / 2 - 1, -12), new MeshBasicMaterial({ map, side: BackSide, alphaTest: 0.5 })), LAYER.trees + radius / 100); // nearer ring first
}
const skyMap = ({ sky, cloud, overcast }) => canvas(2048, 1024, (g, w, h) => {
  const s = g.createLinearGradient(0, 0, 0, h / 2); [0, 0.55, 0.85, 1].forEach((at, i) => s.addColorStop(at, sky[i])); g.fillStyle = s; g.fillRect(0, 0, w, h);
  const r = seeded(11), puff = (x, y, q, v, a) => { const c = g.createRadialGradient(x, y, 0, x, y, q); c.addColorStop(0, `rgba(${v},${v + 3},${v + 8},${a})`); c.addColorStop(1, `rgba(${v},${v + 3},${v + 8},0)`); g.fillStyle = c; g.fillRect(x - q, y - q, q * 2, q * 2); };
  if (overcast) { // a heavy, layered ceiling
    for (let i = 0; i < 520; i++) {
      const y = h * 0.47 * Math.sqrt(r()), x = r() * w, q = 30 + r() * 110 * (1.2 - y / (h * 0.5)), v = r() < 0.5 ? 78 + r() * 40 : 165 + r() * 50;
      g.save(); g.translate(0, y); g.scale(1, 0.32); for (const ox of [-w, 0, w]) if (x + ox > -q && x + ox < w + q) puff(x + ox, 0, q, v, 0.1); g.restore();
    }
    return;
  }
  for (let i = 0; i < 26; i++) { // small fair-weather clouds: many little puffs, piled high in the middle and flat underneath
    const x = r() * w, y = h * (0.25 + r() * 0.19), size = 14 + r() * 38;
    for (let k = 0; k < 110; k++) { const u = (r() + r() - 1) * 2, rise = r() * size * 0.75 * (1 - Math.abs(u) / 2); puff(x + u * size, y - rise, size * (0.08 + r() * 0.2), 200 + (rise / size) * 60, r() * cloud); }
  }
});
function scrub({ ink, size: big, floor }) {
  const map = canvas(256, 256, (g) => {
    const r = seeded(5); g.lineCap = 'round'; g.fillStyle = 'rgba(140,130,90,.02)'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { const x = 128 + (r() - 0.5) * 110, lean = (r() - 0.5) * 120, tall = 50 + r() * r() * 190; g.strokeStyle = ink[i % 4]; g.lineWidth = 1.6 + r() * 1.8; g.beginPath(); g.moveTo(x, 256); g.quadraticCurveTo(x, 256 - tall * 0.6, x + lean, 256 - tall); g.stroke(); }
  });
  const blade = new PlaneGeometry(1, 1).translate(0, 0.46, 0), m = new InstancedMesh(mergeGeometries([blade, blade.clone().rotateY(Math.PI / 2)]), new MeshBasicMaterial({ map, side: DoubleSide, alphaTest: 0.3 }), TUFTS);
  const r = seeded(23), at = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3();
  for (let i = 0; i < TUFTS;) {
    const x = (r() - 0.5) * 38, z = 8 - r() * 40, y = height(x, z), size = (y > 0.6 ? 0.45 : 0.14) + r() * (y > 0.6 ? 0.75 : 0.2);
    if (Math.abs(x) < 3 && z > -2.5 && z < 1.2 || (y > 0.6 && noise(x * 0.28, z * 0.28 + 40) < 0.45)) continue; // keep the floor clear, and grow in patches
    if (y < 0.6 && r() > floor) continue;
    m.setMatrixAt(i, at.compose(p.set(x, y, z), q.setFromAxisAngle(up, r() * 6), s.set(size * big, size * big * (0.6 + r() * 0.5), size * big))); m.setColorAt(i++, new Color().setScalar(0.75 + r() * 0.5));
  }
  m.frustumCulled = false;
  return m;
}
const PATH_LIFT = 0.04; // clears the coarse ground mesh
/** A worn concrete path up the middle of the bay. */
function path() {
  const map = canvas(256, 256, (g, w, h) => { g.fillStyle = '#a39c90'; g.fillRect(0, 0, w, h); blotches(g, w, h, 40, '70,62,54', 0.2, 50); grain(g, w, h, 60); g.fillStyle = 'rgba(50,44,38,.5)'; g.fillRect(0, 0, w, 3); }, { repeat: true });
  const geo = new PlaneGeometry(1.35, 22, 1, 44).rotateX(-Math.PI / 2).translate(0, 0, -6), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) { p.setY(i, height(0, p.getZ(i)) + PATH_LIFT); uv.setY(i, uv.getY(i) * 11); }
  const m = new Mesh(geo, new MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -1 })); m.receiveShadow = true; return m;
}
/** Painted boards beside the bay, so distance still means something outdoors. */
function boards() {
  const n = CONFIG.yards.length, map = canvas(256, 128 * n, (g) => CONFIG.yards.forEach((y, i) => { g.fillStyle = '#e9e4d6'; g.fillRect(0, i * 128, 256, 128); g.fillStyle = '#22282b'; g.font = '800 92px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(String(y), 128, i * 128 + 96); }));
  return new Mesh(mergeGeometries(CONFIG.yards.flatMap((y, i) => [-1, 1].map((side) => {
    const geo = new PlaneGeometry(0.6, 0.3).translate(side * (3.6 + i * 0.35), 0.35, -y * YARD), uv = geo.attributes.uv; for (let k = 0; k < 4; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / n); return geo;
  }))), new MeshLambertMaterial({ map, side: DoubleSide }));
}

export function buildOutdoor(renderer, tier, look) {
  const { light, fall } = look;
  const group = new Group(), dome = layer(new Mesh(new SphereGeometry(SKY, 32, 20), new MeshBasicMaterial({ map: skyMap(look), side: BackSide, fog: false })), LAYER.sky);
  const grass = scrub(look.grass), signs = boards(), sun = new DirectionalLight(...light.sun);
  sun.position.set(-9, 13, 3); sun.target.position.set(0, 0, -10); sun.castShadow = true; sun.position.add(sun.target.position);
  const { shadow } = sun, cam = shadow.camera; shadow.mapSize.setScalar(tier.shadow); shadow.autoUpdate = false; shadow.bias = -0.0006; shadow.normalBias = 0.03;
  Object.assign(cam, { left: -11, right: 11, top: 13, bottom: -13, near: 1, far: 40 }); cam.updateProjectionMatrix();
  group.add(terrain(tier.terrain, look.ground), dome, treeline(look.trees, 60, 21, 3, 1.35), treeline(look.trees, 50, 15, 8, 1), grass, signs, sun, sun.target, new HemisphereLight(light.sky, light.bounce, light.fill));

  if (look.path) group.add(path());
  const weather = fall && new Weather(fall); if (weather) group.add(weather);

  const world = new Scene(); // what metal reflects outdoors: the sky above and sand below
  world.add(new Mesh(dome.geometry, dome.material), new Mesh(new CylinderGeometry(60, 60, 0.1, 24).translate(0, -4, 0), new MeshBasicMaterial({ color: look.ground.sand })));
  const pm = new PMREMGenerator(renderer), environment = pm.fromScene(world, 0.02, 0.1, 300).texture; pm.dispose();
  group.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
  return {
    group, environment, background: new Color(look.sky[3]), fog: new Fog(...look.fog),
    update(now, eye) { weather?.update(now, eye); },
    setScenery(share) { grass.count = Math.round(TUFTS * share); weather?.setShare(share); }, refresh(stage) { signs.visible = !stage; shadow.needsUpdate = true; },
  };
}
