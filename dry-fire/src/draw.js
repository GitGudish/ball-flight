// Shared drawing helpers: canvas textures, and merging many parts into one mesh so each costs a single draw call.
import { BoxGeometry, BufferAttribute, CanvasTexture, Color, ExtrudeGeometry, Mesh, RepeatWrapping, SRGBColorSpace, Shape, mergeGeometries } from 'three';

/** Set once at start-up from the quality tier. */
export const detail = { texture: 1, anisotropy: 8, panels: 1 };

export function canvas(w, h, paint, { repeat = false, data = false } = {}) {
  const c = document.createElement('canvas'), k = detail.texture; c.width = w * k; c.height = h * k;
  const g = c.getContext('2d'); g.scale(k, k); paint(g, w, h);
  const t = new CanvasTexture(c); t.anisotropy = detail.anisotropy;
  if (!data) t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
/** Lightens and darkens every pixel a little, which is most of what makes a flat colour look like a material. */
export function grain(g, w, h, amount) {
  const img = g.getImageData(0, 0, g.canvas.width, g.canvas.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
}
/** Soft random patches, for wear and staining. They wrap around the edges, so repeating textures show no seams. */
export function blotches(g, w, h, count, colour, alpha, size) {
  for (let i = 0; i < count; i++) {
    const r = size * (0.3 + Math.random()), a = alpha * Math.random(), x0 = Math.random() * w, y0 = Math.random() * h;
    for (const x of [x0 - w, x0, x0 + w]) for (const y of [y0 - h, y0, y0 + h]) {
      if (x < -r || x > w + r || y < -r || y > h + r) continue;
      const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(${colour},${a})`); s.addColorStop(1, `rgba(${colour},0)`);
      g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
}
/** Gives a part one colour, ready for merging. */
export function tint(geo, colour) {
  const out = geo.index ? geo.toNonIndexed() : geo, c = new Color(colour), n = out.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  out.deleteAttribute('uv'); out.setAttribute('color', new BufferAttribute(a, 3));
  return out;
}
export const box = (colour, w, h, d, x, y, z, tilt = 0) => tint(new BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), colour);
/** A bevelled part cut from a side profile. Points are [z, y]; `width` runs across. */
export function profile(colour, points, width, { bevel = 0.0012, hole, x = 0 } = {}) {
  const s = new Shape(); s.setFromPoints(points.map(([a, b]) => ({ x: a, y: b })));
  if (hole) { const h = new Shape(); h.setFromPoints(hole.map(([a, b]) => ({ x: a, y: b }))); s.holes.push(h); }
  const depth = width - bevel * 2;
  return tint(new ExtrudeGeometry(s, { depth, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, steps: 1 })
    .translate(0, 0, -depth / 2).rotateY(-Math.PI / 2).translate(x, 0, 0), colour);
}
/** Solid things are drawn nearest first, so whatever they hide costs nothing. Three.js can't tell for scenery built around the origin, so it is given a place in the queue. */
export const LAYER = { ground: 10, trees: 20, sky: 30 };
export const layer = (mesh, order) => { mesh.renderOrder = order; return mesh; };
/** Repeatable random numbers, so scenery looks the same every visit. */
export const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const merged = (parts, material) => new Mesh(mergeGeometries(parts), material);
