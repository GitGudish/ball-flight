import { simulate, at, flight } from './physics.js';

// Finds the real-world flight that best explains what the camera saw.
// Unknowns: [log speed, launch angle, direction, curve axis, impact time error, log scale].
// Scale is there because one camera cannot tell a small near scene from a big far one:
// it only knows size from the phone height the player entered, which is rarely exact.
// Each has a prior: film from behind shows direction and height well but speed
// poorly, so speed leans on the player's usual carry for the club.
const PRIOR_SD = [0.1, 5, 6, 8, 0.02, 0.12];
const STEP = [0.01, 0.3, 0.3, 1, 0.004, 0.01];
const PIXEL_SD = 3; // at 1080 px wide, covers tap and lens error as well as detection

const start = (club) => [0, club.vla, 0, 0, 0, 0];
const toShot = (p, club) => ({
  speed: club.speed * Math.exp(p[0]), vla: p[1], hla: p[2], axis: p[3], spin: club.spin,
});

function project(cam, path, p, t) {
  t += p[4];
  if (t < 0) return null;
  const q = at(path, t), k = Math.exp(-p[5]);
  return cam.project(cam.ballPos.x + q.x * k, cam.ballPos.y + q.y * k, q.z * k);
}

function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const k = M[r][i] / M[i][i];
      for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

// One regularised least-squares fit to fixed matches [{t, x, y}].
function refine(p, matches, cam, club, sd, iters = 5) {
  const prior = start(club), n = p.length;
  const tMax = Math.max(...matches.map((m) => m.t)) + 0.05;
  const predict = (q) => {
    const path = simulate(toShot(q, club), tMax);
    return matches.map((m) => project(cam, path, q, m.t));
  };
  let A;
  for (let it = 0; it < iters; it++) {
    const base = predict(p);
    const moved = STEP.map((s, k) => predict(p.map((v, i) => (i === k ? v + s : v))));
    A = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 1 / PRIOR_SD[i] ** 2 : 0)));
    const g = p.map((v, i) => (prior[i] - v) / PRIOR_SD[i] ** 2);
    matches.forEach((m, mi) => {
      if (!base[mi] || moved.some((v) => !v[mi])) return;
      for (const ax of ['x', 'y']) {
        const r = m[ax] - base[mi][ax];
        const J = STEP.map((s, k) => (moved[k][mi][ax] - base[mi][ax]) / s);
        const wt = 1 / (sd * sd) / (1 + (r / (4 * sd)) ** 2);
        for (let i = 0; i < n; i++) {
          g[i] += wt * J[i] * r;
          for (let j = 0; j < n; j++) A[i][j] += wt * J[i] * J[j];
        }
      }
    });
    const d = solve(A, g);
    p = p.map((v, i) => v + Math.max(-20 * STEP[i], Math.min(20 * STEP[i], d[i])));
    p[1] = Math.max(1, Math.min(60, p[1]));
  }
  return { p, A };
}

// How far off the finish could be: 1-sigma along and across the shot, in metres.
function landingError(p, A, club, base) {
  const n = p.length;
  const grads = STEP.slice(0, 4).map((s, k) => {
    const f = flight(toShot(p.map((v, i) => (i === k ? v + s : v)), club)).finish;
    return { x: (f.x - base.finish.x) / s, y: (f.y - base.finish.y) / s };
  });
  const len = base.total || 1, ux = base.finish.x / len, uy = base.finish.y / len;
  const variance = (fn) => {
    const g = [...grads.map(fn), 0, 0];
    const c = solve(A.map((r) => [...r]), g);
    let v = 0;
    for (let i = 0; i < n; i++) v += g[i] * c[i];
    return Math.max(0, v);
  };
  // Floors cover what the model cannot see: wind, slope, bounce.
  return {
    along: Math.hypot(Math.sqrt(variance((g) => g.x * ux + g.y * uy)), len * 0.04),
    across: Math.hypot(Math.sqrt(variance((g) => g.x * uy - g.y * ux)), len * 0.02),
  };
}

function describe(p, A, matches, cam, club) {
  const result = flight(toShot(p, club));
  const lastT = Math.min(result.path.length / 100, Math.max(...matches.map((m) => m.t)) + 6);
  const trace = [];
  for (let t = 0; t < lastT; t += t < 0.1 ? 0.002 : 0.02) {
    const q = project(cam, result.path, p, t - p[4]);
    if (q) trace.push({ x: q.x, y: q.y, t });
  }
  const sd = p.map((_, i) => Math.sqrt(Math.max(0, solve(A.map((r) => [...r]), p.map((__, j) => +(i === j)))[i])));
  return { ...result, matches, trace, error: { ...landingError(p, A, club, result), speed: Math.hypot(sd[0], 0.03), vla: sd[1], hla: sd[2] } };
}

// points: [{ t, x, y }] touched by hand, for clips where the ball can't be found.
export function fitPoints(points, cam, club, width) {
  const { p, A } = refine(start(club), points, cam, club, PIXEL_SD * 1.5 * Math.max(1, width / 1080), 14);
  return describe(p, A, points, cam, club);
}

// frames: [{ t: seconds after impact, blobs: [{x, y}] }]. Returns null if no ball found.
export function track(frames, cam, club, width, height) {
  frames = frames.filter((f) => f.t > 0.03);
  const scale = Math.max(1, width / 1080), sd = PIXEL_SD * scale;
  const tMax = Math.max(0.1, ...frames.map((f) => f.t)) + 0.05;

  // Compares "the ball is here" with "a stray blob happens to be here", frame by frame.
  // The ball is often lost part way, so the best run from the start is what counts.
  const match = (p, gate) => {
    const path = simulate(toShot(p, club), tMax);
    const all = [];
    let sum = 0, score = 0, upTo = 0, visible = 0, seenAt = 0;
    for (const f of frames) {
      const q = project(cam, path, p, f.t);
      if (!q || q.x < 0 || q.y < 0 || q.x >= width || q.y >= height) continue;
      visible++;
      let best = null, bd = gate * gate, crowd = 0;
      const R = gate * 6;
      for (const b of f.blobs) {
        const d = (b.x - q.x) ** 2 + (b.y - q.y) ** 2;
        if (d < R * R) crowd++;
        if (d < bd) { bd = d; best = b; }
      }
      const luck = Math.min(0.9, Math.max(0.02, (crowd - (best ? 1 : 0)) / 36));
      if (best) {
        sum += Math.log(0.6 / luck) + 0.5 - bd / (gate * gate);
        all.push({ t: f.t, x: best.x, y: best.y });
      } else sum += Math.log(0.4 / (1 - luck));
      if (sum > score) { score = sum; upTo = all.length; seenAt = visible; }
    }
    return { matches: all.slice(0, upTo), score, visible: seenAt };
  };

  // Coarse sweep over plausible launches, then polish the most promising.
  const seeds = [];
  for (let ds = -0.16; ds <= 0.17; ds += 0.08) {
    for (let vla = 3; vla <= Math.min(55, club.vla + 16); vla += 1.5) {
      for (let hla = -20; hla <= 20; hla += 1) {
        const p = [ds, vla, hla, 0, 0, 0];
        const m = match(p, 28 * scale);
        if (m.matches.length >= 5) seeds.push({ p, score: m.score });
      }
    }
  }
  seeds.sort((a, b) => b.score - a.score);
  let best = null;
  for (const seed of seeds.slice(0, 40)) {
    let p = seed.p, A, m;
    for (const gate of [28, 16, 9, 6]) {
      m = match(p, gate * scale);
      if (m.matches.length < 5) break;
      ({ p, A } = refine(p, m.matches, cam, club, sd));
    }
    if (!A) continue;
    m = match(p, 6 * scale);
    if (m.matches.length < 6) continue;
    if (!best || m.score > best.m.score) best = { p, A, m };
  }
  if (!best) return null;

  // Thousands of paths were tried, so a good score has to be well beyond luck.
  const { m } = best;
  if (m.score < 17 || m.matches.filter((q) => q.t < 0.6).length < 4) return null;
  const seen = m.matches.length / m.visible;
  return { ...describe(best.p, best.A, m.matches, cam, club), seen, score: m.score };
}
