// Finds small things that differ from the still scene. Works on greyscale frames.

export function toGray(rgba, out = new Uint8Array(rgba.length / 4)) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return out;
}

const P = 32, MAX = 80; // patch size, and the most camera movement followed, in pixels

// Picks textured patches to measure camera movement by. When the horizon's height is
// known they come from the band around it: trees and hills are far away, so unlike the
// ground they show how the phone turned and not how far the hands drifted.
export function anchors(g, w, h, horizon = null) {
  if (horizon !== null) {
    const far = patches(g, w, h, horizon - h * 0.22, horizon + h * 0.05, 7, 4);
    if (far.length >= 6) return far;
  }
  return patches(g, w, h, 0, h, 4, 6);
}
function patches(g, w, h, top, bottom, cols, rows) {
  const out = [], m = MAX + 2;
  top = Math.max(m, Math.round(top)); bottom = Math.min(h - m, Math.round(bottom));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const xa = m + Math.floor((c * (w - 2 * m)) / cols), xb = m + Math.floor(((c + 1) * (w - 2 * m)) / cols) - P;
      const ya = top + Math.floor((r * (bottom - top)) / rows), yb = Math.min(bottom - P, top + Math.floor(((r + 1) * (bottom - top)) / rows));
      let best = null;
      for (let y = ya; y <= yb; y += 12) {
        for (let x = xa; x <= xb; x += 12) {
          let gx = 0, gy = 0;
          for (let j = 0; j < P; j += 2) {
            for (let i = 0; i < P; i += 2) {
              const k = (y + j) * w + x + i;
              gx += Math.abs(g[k + 2] - g[k]); gy += Math.abs(g[k + 2 * w] - g[k]);
            }
          }
          const s = Math.min(gx, gy);
          if (!best || s > best.s) best = { x, y, s };
        }
      }
      if (best && best.s > ((P * P) / 4) * 3) out.push(best);
    }
  }
  return out.sort((a, b) => b.s - a.s).slice(0, 15);
}

// A camera move {dx, dy, a}: shift plus a small turn `a` (radians) about the middle.
// It takes a point in the reference frame to where that point sits now.
export const NONE = { dx: 0, dy: 0, a: 0, ok: true };
export function toFrame(m, x, y, w, h) {
  return { x: x + m.dx - m.a * (y - h / 2), y: y + m.dy + m.a * (x - w / 2) };
}
export function toRef(m, x, y, w, h) {
  const u = x - m.dx, v = y - m.dy;
  return { x: u + m.a * (v - h / 2), y: v - m.a * (u - w / 2) };
}

// Finds each patch again and fits one camera move to them. Patches that disagree
// (a moving golfer) are dropped. `near` is the move of a neighbouring frame, if known.
export function cameraMove(ref, spots, cur, w, h, near = null) {
  if (spots.length < 3) return NONE;
  const votes = spots.map(({ x, y }) => {
    const p = near ? toFrame(near, x + P / 2, y + P / 2, w, h) : null;
    const cx = p ? Math.round(p.x - x - P / 2) : 0, cy = p ? Math.round(p.y - y - P / 2) : 0;
    let best = Infinity, dx = 0, dy = 0;
    const scan = (x0, y0, span, by) => {
      for (let v = Math.max(-MAX, y0 - span); v <= Math.min(MAX, y0 + span); v += by) {
        for (let u = Math.max(-MAX, x0 - span); u <= Math.min(MAX, x0 + span); u += by) {
          let e = 0;
          for (let j = 0; j < P && e < best; j += 3) {
            const a = (y + j) * w + x, b = (y + j + v) * w + x + u;
            for (let i = 0; i < P; i += 2) e += Math.abs(ref[a + i] - cur[b + i]);
          }
          if (e < best) { best = e; dx = u; dy = v; }
        }
      }
    };
    if (near) scan(cx, cy, 7, 1); else { scan(0, 0, MAX, 2); scan(dx, dy, 2, 1); }
    return { x: x + P / 2 - w / 2, y: y + P / 2 - h / 2, dx, dy };
  });
  const mid = (k) => votes.map((v) => v[k]).sort((a, b) => a - b)[votes.length >> 1];
  let m = { dx: mid('dx'), dy: mid('dy'), a: near ? near.a : 0 }, used = [];
  for (const tol of [14, 5, 2.5, 2]) {
    used = votes.filter((v) => Math.hypot(v.dx - m.dx + m.a * v.y, v.dy - m.dy - m.a * v.x) < tol);
    if (used.length < 3) break;
    const n = used.length, av = (f) => used.reduce((t, v) => t + f(v), 0) / n;
    const X = av((v) => v.x), Y = av((v) => v.y), U = av((v) => v.dx), V = av((v) => v.dy);
    let num = 0, den = 1e4;
    for (const v of used) { num += (v.x - X) * (v.dy - V) - (v.y - Y) * (v.dx - U); den += (v.x - X) ** 2 + (v.y - Y) ** 2; }
    const a = num / den;
    m = { a, dx: U + a * Y, dy: V - a * X };
  }
  // Lost track since the neighbouring frame: search the whole range.
  m.ok = used.length * 2 >= votes.length;
  return near && !m.ok ? cameraMove(ref, spots, cur, w, h) : m;
}

// Per-pixel median of aligned frames: removes anything that only passes through.
export function median(frames, moves, w, h) {
  const out = new Uint8Array(w * h), n = frames.length, v = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    const at = moves.map((m) => toFrame(m, 0, y, w, h));
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < n; k++) {
        const xx = Math.min(w - 1, Math.max(0, Math.round(at[k].x + x)));
        const yy = Math.min(h - 1, Math.max(0, Math.round(at[k].y + moves[k].a * x)));
        const val = frames[k][yy * w + xx];
        let j = k;
        while (j > 0 && v[j - 1] > val) { v[j] = v[j - 1]; j--; }
        v[j] = val;
      }
      out[y * w + x] = v[n >> 1];
    }
  }
  return out;
}

// Small blobs in `cur` that are not in `bg`; coordinates are in the bg frame.
export function blobs(cur, bg, w, h, move, { maxArea = 500, keep = 120, below = h } = {}) {
  const end = Math.min(h - 1, below), raw = new Int16Array(w * h);
  for (let y = 0; y <= end; y++) {
    const at = toFrame(move, 0, y, w, h);
    for (let x = 0; x < w; x++) {
      const xx = Math.round(at.x + x), yy = Math.round(at.y + move.a * x);
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) raw[y * w + x] = cur[yy * w + xx] - bg[y * w + x];
    }
  }
  // Averaging each 3x3 patch cuts sensor noise to a third but keeps a ball two pixels wide.
  const row = new Int16Array(w * h), diff = new Uint8Array(w * h);
  for (let y = 0; y <= end; y++) for (let i = y * w + 1; i < (y + 1) * w - 1; i++) row[i] = raw[i - 1] + raw[i] + raw[i + 1];
  // Sky is calm and trees are busy, so each tile of the picture sets its own threshold.
  const T = 90, tw = Math.ceil(w / T), th = Math.ceil(h / T), hist = new Uint32Array(tw * th * 256);
  for (let y = 1; y < end; y++) {
    const tr = Math.floor(y / T) * tw;
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const d = Math.abs(row[i - w] + row[i] + row[i + w]) / 9;
      // Edges flicker with tiny camera movement, so ask more of them.
      const edge = Math.abs(bg[i + 1] - bg[i - 1]) + Math.abs(bg[i + w] - bg[i - w]);
      const v = Math.min(255, Math.max(0, d - edge / 3)) * 4; // quarter levels, capped
      diff[i] = Math.min(255, v);
      hist[(tr + Math.floor(x / T)) * 256 + diff[i]]++;
    }
  }
  const limit = new Uint8Array(tw * th);
  for (let k = 0; k < limit.length; k++) {
    let n = 0, acc = 0, p = 0;
    for (let v = 0; v < 256; v++) n += hist[k * 256 + v];
    while (p < 255 && (acc += hist[k * 256 + p]) < n * 0.98) p++;
    limit[k] = Math.min(160, Math.max(14, p * 1.5 + 4));
  }

  const found = [], stack = [];
  for (let s = 0; s < diff.length; s++) {
    if (!diff[s]) continue;
    const thr = limit[Math.floor(((s / w) | 0) / T) * tw + Math.floor((s % w) / T)];
    if (diff[s] < thr) continue;
    let sum = 0, sx = 0, sy = 0, area = 0, peak = 0;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop(), d = diff[i];
      if (d < thr) continue;
      diff[i] = 0;
      const x = i % w, y = (i / w) | 0;
      sum += d; sx += d * x; sy += d * y; area++;
      if (d > peak) peak = d;
      if (x > 0) stack.push(i - 1);
      if (x < w - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - w);
      if (y < h - 1) stack.push(i + w);
    }
    if (area >= 3 && area <= maxArea) found.push({ x: sx / sum, y: sy / sum, area, rank: sum / thr });
  }
  found.sort((a, b) => b.rank - a.rank);
  return found.slice(0, keep);
}

// The ball at rest: the most ball-like bright blob inside the box, or null.
export function findBall(g, w, h, box) {
  const x0 = Math.max(0, Math.round(box.x0)), x1 = Math.min(w, Math.round(box.x1));
  const y0 = Math.max(0, Math.round(box.y0)), y1 = Math.min(h, Math.round(box.y1));
  const bw = x1 - x0, bh = y1 - y0, hist = new Uint32Array(256);
  if (bw < 8 || bh < 8) return null;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[g[y * w + x]]++;
  let mid = 0, acc = 0;
  while ((acc += hist[mid]) < (bw * bh) / 2) mid++;
  const want = (Math.PI / 4) * box.diameter ** 2;
  let best = null;
  // Try stricter and looser cuts so that glare or a pale tee does not hide the ball.
  for (const cut of [0.45, 0.65]) {
    const thr = mid + Math.max(30, (255 - mid) * cut), seen = new Uint8Array(bw * bh), stack = [];
    for (let s = 0; s < seen.length; s++) {
      if (seen[s] || g[(y0 + ((s / bw) | 0)) * w + x0 + (s % bw)] < thr) continue;
      let n = 0, sx = 0, sy = 0, ax = bw, bx = 0, ay = bh, by = 0;
      stack.push(s); seen[s] = 1;
      while (stack.length) {
        const i = stack.pop(), x = i % bw, y = (i / bw) | 0;
        n++; sx += x; sy += y;
        ax = Math.min(ax, x); bx = Math.max(bx, x); ay = Math.min(ay, y); by = Math.max(by, y);
        for (const [u, v] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          const k = v * bw + u;
          if (u >= 0 && v >= 0 && u < bw && v < bh && !seen[k] && g[(y0 + v) * w + x0 + u] >= thr) { seen[k] = 1; stack.push(k); }
        }
      }
      const W = bx - ax + 1, H = by - ay + 1, aspect = W / H;
      if (n < Math.max(12, want * 0.25) || n > want * 6 || aspect < 0.6 || aspect > 1.6 || n / (W * H) < 0.6) continue;
      // With several balls in the box, prefer the one nearest its middle.
      const off = Math.hypot((sx / n - bw / 2) / bw, (sy / n - bh / 2) / bh);
      const score = 1 - Math.abs(Math.log(n / want)) / 2 - Math.abs(Math.log(aspect)) + n / (W * H) - off;
      if (!best || score > best.score) best = { x: x0 + sx / n, y: y0 + sy / n, r: Math.sqrt(n / Math.PI), score };
    }
  }
  if (best) best.contrast = contrast(g, w, h, best.x, best.y, best.r);
  return best && best.contrast > 20 ? best : null;
}

// How much brighter a disc is than its surroundings.
export function contrast(g, w, h, cx, cy, r) {
  let inn = 0, a = 0, out = 0, b = 0;
  const R = Math.ceil(r * 2);
  for (let j = -R; j <= R; j++) {
    for (let i = -R; i <= R; i++) {
      const x = Math.round(cx + i), y = Math.round(cy + j), d = Math.hypot(i, j);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (d <= r * 0.7) { inn += g[y * w + x]; a++; } else if (d >= r * 1.5 && d <= r * 2) { out += g[y * w + x]; b++; }
    }
  }
  return a && b ? inn / a - out / b : 0;
}

// How wide a resting ball looks, in pixels, to a fraction of a pixel: the half-bright edge
// is found along rays from its middle. A club, tee, shadow or grass spoils some rays and
// not most of them, so the middle value stands. Null if there is no clear edge.
export function ballSize(g, w, h, { x, y, r }) {
  const at = (px, py) => {
    const i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j;
    if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return 0;
    const k = j * w + i;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + w] * (1 - u) + g[k + w + 1] * u) * v;
  };
  const mid = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const rays = Array.from({ length: 32 }, (_, i) => [Math.cos((i * Math.PI) / 16), Math.sin((i * Math.PI) / 16)]);
  const core = mid(rays.flatMap(([c, s]) => [0.2, 0.4].map((q) => at(x + c * r * q, y + s * r * q))));
  const around = mid(rays.flatMap(([c, s]) => [1.9, 2.3].map((q) => at(x + c * r * q, y + s * r * q))));
  if (core - around < 20) return null;
  const half = (core + around) / 2, step = 0.25, edge = [];
  // Opposite rays are added, so a middle that is slightly off does no harm.
  const reach = ([c, s]) => {
    let was = core;
    for (let q = r * 0.3; q < r * 2.2; q += step) {
      const v = at(x + c * q, y + s * q);
      if (v < half) return q - step * (half - v) / Math.max(1e-6, was - v);
      was = v;
    }
    return null;
  };
  for (let i = 0; i < 16; i++) {
    const a = reach(rays[i]), b = reach(rays[i + 16]);
    if (a !== null && b !== null) edge.push(a + b);
  }
  return edge.length >= 9 ? mid(edge) : null;
}

// Looks for the resting ball close to where it is expected; its position, or null if gone.
export function locate(g, w, h, ball, span = 9) {
  let best = null;
  const scan = (cx, cy, reach, by) => {
    for (let v = -reach; v <= reach; v += by) {
      for (let u = -reach; u <= reach; u += by) {
        const c = contrast(g, w, h, cx + u, cy + v, ball.r) - Math.hypot(cx + u - ball.x, cy + v - ball.y) * 0.3;
        if (!best || c > best.c) best = { x: cx + u, y: cy + v, c };
      }
    }
  };
  scan(ball.x, ball.y, span, 3);
  if (best.c < ball.contrast * 0.55) return null;
  scan(best.x, best.y, 2, 1);
  return { x: best.x, y: best.y };
}
