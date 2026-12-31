// The indoor range. Its light is worked out once at start-up and stored in textures, so it looks lit but costs almost nothing.
import {
  AdditiveBlending, AlwaysDepth, BufferAttribute, Color, DataTexture, DirectionalLight, Fog, Group, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial,
  PMREMGenerator, PlaneGeometry, Scene, Vector3, mergeGeometries,
} from 'three';
import { CONFIG, YARD } from './config.js';
import { LAYER, blotches, box, canvas, grain, layer, merged } from './draw.js';

const { width: W, height: H, length: L, behind: B, lamps } = CONFIG.range;
const lampZ = Array.from({ length: lamps.count }, (_, i) => lamps.first - i * lamps.gap);

const concrete = () => canvas(512, 512, (g, w, h) => {
  g.fillStyle = '#85878a'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 50, '50,52,56', 0.09, 120); blotches(g, w, h, 30, '190,190,185', 0.08, 90); grain(g, w, h, 22);
  g.strokeStyle = 'rgba(25,26,28,.55)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
}, { repeat: true });
const foam = () => canvas(256, 256, (g) => {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = i * 64, y = j * 64, flip = (i + j) % 2;
    for (let k = 0; k < 4; k++) {
      const s = flip ? g.createLinearGradient(x + k * 16, 0, x + k * 16 + 16, 0) : g.createLinearGradient(0, y + k * 16, 0, y + k * 16 + 16);
      s.addColorStop(0, '#3a4047'); s.addColorStop(0.45, '#707880'); s.addColorStop(1, '#2b3036'); g.fillStyle = s;
      if (flip) g.fillRect(x + k * 16, y, 16, 64); else g.fillRect(x, y + k * 16, 64, 16);
    }
  }
  grain(g, 256, 256, 14);
}, { repeat: true });
const rubber = () => canvas(256, 256, (g, w, h) => {
  g.fillStyle = '#6b645c'; g.fillRect(0, 0, w, h); grain(g, w, h, 70);
  for (let y = 0; y < h; y += 64) { const s = g.createLinearGradient(0, y, 0, y + 64); s.addColorStop(0, 'rgba(0,0,0,.75)'); s.addColorStop(0.25, 'rgba(0,0,0,.1)'); s.addColorStop(1, 'rgba(255,240,220,.12)'); g.fillStyle = s; g.fillRect(0, y, w, 64); }
}, { repeat: true });

/** One wall, floor or ceiling. `at(u, v)` gives the point on it, and light from every lamp is added up across it. */
function surface(map, tile, w, h, place, order = LAYER.ground) {
  const geo = place(new PlaneGeometry(w, h, 1, 1)), uv = geo.attributes.uv, p = geo.attributes.position, n = new Vector3().fromBufferAttribute(geo.attributes.normal, 0);
  geo.setAttribute('uv1', uv.clone());
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * h) / tile);
  const [tl, tr, bl] = [0, 1, 2].map((i) => new Vector3().fromBufferAttribute(p, i)), across = tr.clone().sub(tl), up = tl.clone().sub(bl);
  const NU = w > 10 ? 160 : 40, NV = h > 10 ? 160 : 40, px = new Uint8Array(NU * NV * 4), at = new Vector3(), ray = new Vector3();
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const u = (i + 0.5) / NU, v = (j + 0.5) / NV;
    at.copy(bl).addScaledVector(across, u).addScaledVector(up, v);
    let light = 0;
    for (const z of lampZ) for (const x of [-0.8, 0, 0.8]) {
      ray.set(x, H - 0.08, z).sub(at); const d2 = ray.lengthSq() + 0.05;
      light += (Math.max(0, ray.dot(n)) * Math.max(0, ray.y)) / (d2 * d2);
    }
    const edge = Math.min(u * w, (1 - u) * w, v * h, (1 - v) * h), corner = 0.45 + 0.55 * Math.min(1, edge / 0.6); // corners collect shadow
    const k = Math.min(1, (CONFIG.range.ambient + light * 0.8) * corner) * 255;
    px.set([k, k * 0.975, k * 0.93, 255], (j * NU + i) * 4);
  }
  const lightMap = new DataTexture(px, NU, NV); lightMap.magFilter = lightMap.minFilter = LinearFilter; lightMap.channel = 1; lightMap.needsUpdate = true;
  return layer(new Mesh(geo, new MeshBasicMaterial({ map, lightMap, lightMapIntensity: Math.PI * 1.25 })), order);
}

/** Painted distance lines, all in one mesh. The bottom strip of the texture is solid paint. */
function markings() {
  const n = CONFIG.yards.length, map = canvas(256, 64 * (n + 1), (g, w, h) => {
    g.fillStyle = '#d9a92f'; g.font = '800 50px system-ui, sans-serif'; g.textAlign = 'center';
    CONFIG.yards.forEach((y, i) => g.fillText(`${y} YD`, 128, i * 64 + 50)); g.fillRect(0, h - 64, w, 64);
    g.globalCompositeOperation = 'destination-out'; blotches(g, w, h, 160, '0,0,0', 0.7, 14); // scuffs
  });
  const quad = (w, h, x, z, row) => {
    const geo = new PlaneGeometry(w, h).rotateX(-Math.PI / 2).translate(x, 0.004, z), uv = geo.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setY(i, 1 - (row + 0.98 - uv.getY(i) * 0.96) / (n + 1));
    return geo;
  };
  const parts = CONFIG.yards.flatMap((y, i) => [quad(W, 0.05, 0, -y * YARD, n), ...[-1.75, 1.75].map((x) => quad(0.8, 0.2, x, 0.2 - y * YARD, i))]);
  return new Mesh(mergeGeometries(parts), new MeshBasicMaterial({ map, transparent: true, opacity: 0.8 }));
}

/** Everything solid that never moves, merged into one mesh. */
function fittings(simple) {
  const parts = [], add = (...a) => parts.push(box(...a)), far = B - L;
  for (const z of lampZ) {
    add('#24282d', lamps.width + 0.12, 0.05, 0.34, 0, H - 0.03, z);                                        // lamp housing
    add('#6e6052', W, 0.46, 0.05, 0, H - 0.2, z - lamps.gap / 2, 0.5); add('#c8922a', W, 0.03, 0.055, 0, H - 0.4, z - lamps.gap / 2 - 0.1, 0.5); // baffle
  }
  for (const x of [-0.9, 0, 0.9]) add('#6b7178', 0.045, 0.045, 27, x, H - 0.52, -14.4);                     // target rails
  for (const x of [-W / 2 + 0.03, W / 2 - 0.03]) { add('#c8922a', 0.02, 0.07, L, x, 1.12, B - L / 2); add('#1f2226', 0.06, 0.18, L, x, 0.09, B - L / 2); }
  for (let i = 0; i < 5; i++) add('#6a6259', W, 0.05, 0.7, 0, 0.3 + i * 0.62, far + 0.4, -0.65);           // bullet trap
  add('#20242a', 1.7, 0.05, 0.36, 0, 0.93, -0.72); add('#0f1114', 1.5, 0.008, 0.3, 0, 0.959, -0.72); add('#f0b43c', 1.7, 0.012, 0.012, 0, 0.945, -0.535); // bench
  add('#2a2f36', 1.6, 0.9, 0.03, 0, 0.46, -0.86);
  for (const x of [-2.05, 2.05]) { add('#2b3138', 0.06, 2.1, 2.2, x, 1.05, 0.1); add('#f0b43c', 0.07, 0.03, 2.2, x, 2.11, 0.1); }           // stall sides
  return merged(parts, simple ? new MeshLambertMaterial({ vertexColors: true }) : new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25, envMapIntensity: 0.8 }));
}

/** Lamps, plus their soft reflection in the floor: mirrored below it and drawn just after it, so anything in front covers them. */
function lights(scene, reflections) {
  const strip = (y, w, d) => mergeGeometries(lampZ.map((z) => new PlaneGeometry(w, d).rotateX(y > 0 ? Math.PI / 2 : -Math.PI / 2).translate(0, y, z)));
  scene.add(new Mesh(strip(H - 0.058, lamps.width, 0.24), new MeshBasicMaterial({ color: new Color(3, 2.95, 2.8), fog: false })));
  if (!reflections) return;
  const soft = canvas(128, 64, (g) => { const s = g.createRadialGradient(64, 32, 0, 64, 32, 32); s.addColorStop(0, '#fff'); s.addColorStop(1, '#000'); g.translate(-64, 0); g.scale(2, 1); g.fillStyle = s; g.fillRect(0, 0, 128, 64); });
  const glow = new Mesh(strip(-H, 4.4, 2.6), new MeshBasicMaterial({ map: soft, color: 0x3b3a36, blending: AdditiveBlending, depthFunc: AlwaysDepth, depthWrite: false }));
  glow.renderOrder = -1; scene.add(glow);
}

export function buildIndoor(renderer, tier) {
  const scene = new Group();
  const mid = B - L / 2, wall = foam(), H2 = Math.PI / 2;
  scene.add(
    surface(concrete(), 2, W, L, (g) => g.rotateX(-H2).translate(0, 0, mid), tier.reflections ? -2 : LAYER.ground), // reflections are painted straight onto the floor, so then it has to come first
    surface(wall, 1.2, W, L, (g) => g.rotateX(H2).translate(0, H, mid)),
    surface(wall, 1.2, L, H, (g) => g.rotateY(H2).translate(-W / 2, H / 2, mid)),
    surface(wall, 1.2, L, H, (g) => g.rotateY(-H2).translate(W / 2, H / 2, mid)),
    surface(rubber(), 1.6, W, H, (g) => g.translate(0, H / 2, B - L)),
    surface(wall, 1.2, W, H, (g) => g.rotateY(Math.PI).translate(0, H / 2, B)),
    fittings(tier.simple), markings(),
  );
  lights(scene, tier.reflections);
  // Reflections for metal parts, taken from a small stand-in room with bright strips overhead.
  const room = new Scene(); room.background = new Color(0x3a4048);
  for (const z of [-3, -1, 1, 3]) room.add(new Mesh(new PlaneGeometry(4, 0.5).rotateX(H2).translate(0, 2.6, z), new MeshBasicMaterial({ color: new Color(9, 8.8, 8.2) })));
  room.add(new Mesh(new PlaneGeometry(12, 12).rotateX(-H2).translate(0, -1.6, 0), new MeshBasicMaterial({ color: 0x55585c })));
  const pm = new PMREMGenerator(renderer); const environment = pm.fromScene(room, 0.03).texture; pm.dispose();
  const key = new DirectionalLight(0xfff4e0, 1.6); key.position.set(0.6, 3, 1.2); scene.add(key, new HemisphereLight(0xf2f4ff, 0x8a8378, CONFIG.range.fill));
  scene.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
  return { group: scene, background: new Color(0x08090b), fog: new Fog(0x0b0d10, 9, 44), environment, setScenery() {}, refresh() {} };
}
