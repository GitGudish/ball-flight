import { RAD } from './physics.js';

// Pinhole camera held level (no roll), calibrated from two taps:
//   target: far away, so it fixes where the camera points and the horizon
//   ball:   on the ground, so its angle below the horizon fixes its distance
// World frame: camera at x=0,y=0,z=height; +y points at the target.
export function makeCamera({ width, height, fov, camHeight, targetDist, ball, target }) {
  const f = Math.max(width, height) / 2 / Math.tan((fov * RAD) / 2);
  const cx = width / 2, cy = height / 2;
  const u = (target.x - cx) / f, w = -(target.y - cy) / f;
  const wanted = Math.atan2(-camHeight, targetDist);
  let lo = -1.2, hi = 1.2;
  for (let i = 0; i < 50; i++) {
    const p = (lo + hi) / 2;
    const el = Math.atan2(Math.sin(p) + w * Math.cos(p), Math.hypot(u, Math.cos(p) - w * Math.sin(p)));
    if (el < wanted) lo = p; else hi = p;
  }
  const pitch = (lo + hi) / 2, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const yaw = -Math.atan2(u, cp - w * sp), cw = Math.cos(yaw), sw = Math.sin(yaw);

  const ray = (px, py) => {
    const a = (px - cx) / f, b = -(py - cy) / f;
    const fwd = cp - b * sp;
    return { x: a * cw + fwd * sw, y: fwd * cw - a * sw, z: sp + b * cp };
  };
  const project = (x, y, z) => {
    const dz = z - camHeight;
    const a = x * cw - y * sw, fwd = x * sw + y * cw;
    const depth = fwd * cp + dz * sp;
    if (depth < 0.05) return null;
    return { x: cx + (f * a) / depth, y: cy - (f * (dz * cp - fwd * sp)) / depth, depth };
  };
  // A ball's true size gives its distance, and so the phone's height, from how wide it looks.
  const bySize = (at, wide) => {
    const r = ray(at.x, at.y), depth = (f * 0.0427) / wide;
    return { dist: Math.hypot(r.x, r.y) * depth, height: -r.z * depth };
  };
  if (!ball) return { f, project, bySize };
  const r = ray(ball.x, ball.y);
  if (r.z >= -0.01) return null; // ball tapped at or above the horizon
  const s = -camHeight / r.z;
  return { f, project, bySize, ballPos: { x: r.x * s, y: r.y * s } };
}

// The guide box for the ball, in picture pixels. Simulated shots read equally well from
// 1.5 to 4 m and worse by 6 m, so it is sized and first placed for a ball 2.4 to 3.8 m
// away. `at` (fractions of the picture) is where the player has dragged it, if anywhere.
export function ballBox(view, at = null) {
  const { width, height } = view;
  const cam = makeCamera({ ...view, target: { x: width / 2, y: height * 0.54 }, ball: null });
  const near = cam.project(0, 2.4, 0), far = cam.project(0, 3.8, 0), mid = cam.project(0, 3, 0);
  if (!near || !far || !mid) return null;
  const w = Math.min(width * 0.6, Math.max(120, 0.6 * (cam.f / mid.depth)));
  const h = Math.min(height * 0.3, Math.max(120, near.y - far.y));
  const fit = (c, size, room) => Math.min(room - size / 2, Math.max(size / 2, c));
  const x = fit(at ? at.x * width : width / 2, w, width), y = fit(at ? at.y * height : (near.y + far.y) / 2, h, height);
  return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, diameter: (cam.f * 0.0427) / mid.depth };
}
