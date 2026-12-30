// Golf ball flight. Axes: x right of aim, y downrange, z up. Metres, seconds.
const MASS = 0.04593, R = 0.02135, RHO = 1.2, G = 9.81;
const K = (RHO * Math.PI * R * R) / (2 * MASS);
export const DT = 0.01;
export const RAD = Math.PI / 180;
export const YD = 0.9144;
export const MPH = 0.44704;

// shot: { speed m/s, vla deg, hla deg (+right), spin rpm, axis deg (+curves right) }
// Drag and lift constants are tuned to published tour-average launch data (carry within ~4%).
// Returns points every DT seconds, ending on the ground (or at tMax).
export function simulate(shot, tMax = 15) {
  const { speed, vla, hla = 0, spin, axis = 0 } = shot;
  const w0 = (spin * 2 * Math.PI) / 60;
  const wx = Math.cos(axis * RAD), wz = -Math.sin(axis * RAD);
  let x = 0, y = 0, z = 0;
  let vx = 0, vy = speed * Math.cos(vla * RAD), vz = speed * Math.sin(vla * RAD);
  const ch = Math.cos(hla * RAD), sh = Math.sin(hla * RAD);
  const pts = [{ x: 0, y: 0, z: 0 }];
  const acc = (vx, vy, vz, t) => {
    const v = Math.hypot(vx, vy, vz) || 1e-6;
    const S = (R * w0 * Math.exp(-t / 25)) / v;
    const cd = 0.22 + 0.3 * Math.min(S, 0.6);
    const cl = Math.min(0.5 * Math.pow(S, 0.45), 0.36);
    // Magnus force acts along (spin axis) x (velocity)
    return [
      K * v * (-cd * vx + cl * -wz * vy),
      K * v * (-cd * vy + cl * (wz * vx - wx * vz)),
      K * v * (-cd * vz + cl * wx * vy) - G,
    ];
  };
  for (let t = 0; t < tMax; t += DT) {
    const a = acc(vx, vy, vz, t);
    const h = DT / 2;
    const mx = vx + a[0] * h, my = vy + a[1] * h, mz = vz + a[2] * h;
    const b = acc(mx, my, mz, t + h);
    const px = x, py = y, pz = z;
    x += mx * DT; y += my * DT; z += mz * DT;
    vx += b[0] * DT; vy += b[1] * DT; vz += b[2] * DT;
    let done = false;
    if (z <= 0 && vz < 0) {
      const f = pz / (pz - z || 1);
      x = px + (x - px) * f; y = py + (y - py) * f; z = 0;
      done = true;
    }
    pts.push({ x: x * ch + y * sh, y: y * ch - x * sh, z });
    if (done) break;
  }
  pts.descent = Math.atan2(-vz, Math.hypot(vx, vy)) / RAD;
  return pts;
}

export function at(pts, t) {
  const i = Math.max(0, t / DT), n = pts.length - 1;
  if (i >= n) return pts[n];
  const k = Math.floor(i), f = i - k, a = pts[k], b = pts[k + 1];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}

// Full flight: path, carry, estimated finish after bounce and roll.
export function flight(shot) {
  const path = simulate(shot);
  const land = path[path.length - 1];
  const carry = Math.hypot(land.x, land.y);
  // Shallow landings run out more. Rough figure for normal turf.
  const roll = carry * Math.min(0.15, Math.max(0.01, 0.22 - 0.0038 * path.descent));
  const before = path[Math.max(0, path.length - 6)];
  const len = Math.hypot(land.x - before.x, land.y - before.y) || 1;
  const finish = {
    x: land.x + (roll * (land.x - before.x)) / len,
    y: land.y + (roll * (land.y - before.y)) / len,
  };
  let apex = 0;
  for (const p of path) apex = Math.max(apex, p.z);
  return { shot, path, land, carry, finish, total: Math.hypot(finish.x, finish.y), apex };
}

// Ball speed that makes `key` ('carry' or 'total') equal `dist`.
export function solveSpeed(shot, dist, key = 'carry') {
  let lo = 2, hi = 110;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (flight({ ...shot, speed: mid })[key] < dist) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// Same shape of shot, but finishing at a known point {x, y}.
export function matchFinish(shot, finish) {
  const speed = solveSpeed(shot, Math.hypot(finish.x, finish.y), 'total');
  const f = flight({ ...shot, speed });
  const turn = Math.atan2(finish.x, finish.y) - Math.atan2(f.finish.x, f.finish.y);
  return flight({ ...shot, speed, hla: (shot.hla || 0) + turn / RAD });
}

// Typical amateur launch; carry (yards) is a starting point each player overrides.
export const CLUBS = [
  ['Driver', 215, 12.5, 2900], ['3 wood', 200, 12.5, 3600], ['5 wood', 188, 14, 4300],
  ['Hybrid', 178, 15, 4600], ['4 iron', 168, 15, 4800], ['5 iron', 160, 16, 5300],
  ['6 iron', 150, 17.5, 6000], ['7 iron', 140, 19, 6700], ['8 iron', 129, 21, 7400],
  ['9 iron', 118, 23.5, 8000], ['PW', 106, 26.5, 8500], ['GW', 93, 29, 8800],
  ['SW', 78, 32, 9000], ['LW', 62, 36, 9000],
].map(([name, carry, vla, spin]) => ({ name, carry, vla, spin }));

export function clubShot(club) {
  const s = { vla: club.vla, hla: 0, spin: club.spin, axis: 0 };
  return { ...s, speed: solveSpeed(s, club.carry * YD) };
}
