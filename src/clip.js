import { toGray, findBall, ballSize, locate, contrast, toFrame } from './detect.js';
import { alignAll } from './live.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Where and when a phone video was shot, if the file says so.
export async function readInfo(file) {
  const end = Math.max(0, file.size - 8e6);
  const parts = await Promise.all([file.slice(0, 2e6), file.slice(end)].map((b) => b.arrayBuffer()));
  const text = parts.map((b) => new TextDecoder('latin1').decode(b)).join('\n');
  const at = text.match(/([+-]\d{2}\.\d{3,8})([+-]\d{3}\.\d{3,8})(?=[+\-/])/);
  const when = text.match(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d{4}/);
  const place = at && { lat: +at[1], lng: +at[2] };
  const time = when ? Date.parse(when[0].replace(/(\d\d)$/, ':$1')) : file.lastModified;
  return {
    place: place && Math.abs(place.lat) <= 85 && Math.abs(place.lng) <= 180 && (place.lat || place.lng) ? place : null,
    time: time || Date.now(),
  };
}

// A saved video: finds the strike by sound, steps through frames, and reads the flight.
export class Clip {
  constructor(video) { this.v = video; this.state = 'off'; }

  async open(file, onProgress = () => {}) {
    this.height = undefined;
    const v = this.v, run = this.run = {};
    Object.assign(this, { state: 'opening', W: 0, H: 0, ball: null, aim: null, points: [], list: [], strike: 0, markAt: 0, impact: 0, slow: 1, time: 0 });
    this.url = URL.createObjectURL(file);
    v.muted = true;
    await new Promise((ok, bad) => {
      v.onloadeddata = ok;
      v.onerror = () => bad(new Error('This video format can’t be opened in your browser.'));
      v.src = this.url;
      v.load();
      setTimeout(() => bad(new Error('The video took too long to open.')), 20000);
    });
    if (this.run !== run) return false;
    const k = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
    this.W = Math.round(v.videoWidth * k); this.H = Math.round(v.videoHeight * k);
    if (!isFinite(v.duration)) { v.currentTime = 1e7; await wait(300); }
    this.duration = isFinite(v.duration) ? v.duration : v.currentTime;
    this.fps = await this.measureFps();
    const [sounds, motion] = [await strikeSounds(file), await this.watch(onProgress)];
    if (this.run !== run) return false;
    this.guesses = chooseStrike(sounds, motion).filter((t) => t < this.duration - 0.7);
    this.strike = this.guesses.shift() ?? this.duration * 0.4;
    // Just before the strike the club is up and out of the way, so the ball is easy to mark.
    await this.seek(this.strike - 0.3);
    return this.run === run;
  }

  close() {
    this.run = null; this.state = 'off';
    this.v.onloadeddata = this.v.onerror = null;
    this.v.pause(); this.v.removeAttribute('src'); this.v.load();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = this.ref = null; this.list = [];
  }

  async measureFps() {
    const v = this.v, times = [];
    if (!v.requestVideoFrameCallback) return 30;
    let on = true;
    const tick = (_, m) => { times.push(m.mediaTime); if (on) v.requestVideoFrameCallback(tick); };
    v.currentTime = 0;
    v.requestVideoFrameCallback(tick);
    // Slow playback so a busy phone does not skip frames.
    try { v.playbackRate = 0.5; await v.play(); await wait(900); } catch { /* autoplay blocked */ }
    on = false; v.pause(); v.playbackRate = 1;
    const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g > 0.002).sort((a, b) => a - b);
    return gaps.length < 4 ? 30 : Math.min(240, Math.max(15, 1 / gaps[Math.floor(gaps.length * 0.4)]));
  }

  // Shows the frame at t; resolves to that frame's own timestamp where the browser reports it.
  async seek(t) {
    const v = this.v;
    t = Math.min(this.duration - 0.001, Math.max(0, t));
    let mt = null;
    if (Math.abs(v.currentTime - t) > 1e-4) {
      let id;
      const shown = v.requestVideoFrameCallback
        ? new Promise((r) => { id = v.requestVideoFrameCallback((_, m) => { mt = m.mediaTime; r(); }); }) : null;
      await new Promise((r) => {
        const done = () => { clearTimeout(timer); v.removeEventListener('seeked', done); r(); };
        const timer = setTimeout(done, 2000);
        v.addEventListener('seeked', done);
        v.currentTime = t;
      });
      if (shown) { await Promise.race([shown, wait(60)]); v.cancelVideoFrameCallback(id); }
    }
    this.time = t;
    return mt !== null && Math.abs(mt - t) < 0.1 ? mt : t;
  }

  // How much the picture changes over time, from a quick low-resolution play-through.
  async watch(onProgress) {
    const v = this.v, out = [];
    if (!v.requestVideoFrameCallback) return out;
    const c = document.createElement('canvas'), k = 96 / Math.max(this.W, this.H);
    c.width = Math.round(this.W * k); c.height = Math.round(this.H * k);
    const g = c.getContext('2d', { willReadFrequently: true });
    let old = null, was = 0;
    await this.seek(0);
    await this.play(Math.min(3, Math.max(1, this.duration / 5)), this.duration - 0.1, (t) => {
      g.drawImage(v, 0, 0, c.width, c.height);
      const now = toGray(g.getImageData(0, 0, c.width, c.height).data);
      if (old && t > was) out.push({ t: (t + was) / 2, dt: t - was, e: localMotion(old, now, c.width, c.height) });
      old = now; was = t;
      onProgress(t / this.duration);
    });
    return out;
  }

  // Reads the frames around the strike and lines them up with the frame the ball was
  // marked in. `diameter` is the ball's expected size. Null if closed meanwhile.
  async read(diameter, onProgress) {
    const { v, W, H, slow, run } = this;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    const gray = () => { g.drawImage(v, 0, 0, W, H); return toGray(g.getImageData(0, 0, W, H).data); };
    if (this.refAt !== this.markAt || !this.ref) {
      await this.seek(this.markAt);
      this.ref = gray(); this.refAt = this.markAt;
      this.still = document.createElement('canvas');
      this.still.width = W; this.still.height = H;
      this.still.getContext('2d').drawImage(v, 0, 0, W, H);
    }
    const step = Math.max(1 / this.fps, slow / 60);
    const from = Math.max(0, this.strike - 0.35 * slow), end = Math.min(this.duration, this.strike + 1.6 * slow);
    if (end - this.strike < 0.7 * slow) throw new Error('The video ends too soon after the strike. It needs about a second of flight.');
    let list = [];
    const take = (mt) => {
      if (list.length && mt < list[list.length - 1].mt + step * 0.6) return;
      list.push({ mt, gray: gray() });
      onProgress(Math.min(1, Math.max(0, (mt - from) / (end - from))));
    };
    const want = (end - from) / step;
    const t0 = performance.now();
    gray();
    const cost = performance.now() - t0;

    // Reading frames during slow playback is much faster than seeking to each one.
    // If the phone can't keep up, play it again more slowly.
    if (v.requestVideoFrameCallback) {
      let best = [], rate = Math.min(1, step / ((cost * 1.5 + 8) / 1000));
      for (let go = 0; go < 3 && best.length < want * 0.8; go++, rate /= 2) {
        list = [];
        take(await this.seek(from));
        await this.play(Math.max(0.1, rate), end - step, take);
        if (this.run !== run) return null;
        if (list.length > best.length) best = list;
      }
      list = best;
    }
    if (list.length < want * 0.35) {
      list = [];
      for (let t = from; t < end; t += step) {
        const mt = await this.seek(t);
        if (this.run !== run) return null;
        take(mt);
      }
    }
    alignAll(list, this.ref, W, H, this.aim.y * H);
    this.list = list;
    const left = this.ballLeft(diameter);
    if (left !== null) this.strike = left;
    this.impact = this.strike + 0.5 * Math.min(step, 1 / this.fps);
    for (const f of list) f.t = (f.mt - this.impact) / slow;
    return { impact: 0, frames: list, ref: this.ref, ball: this.ball, aim: { x: this.aim.x * W, y: this.aim.y * H }, W, H };
  }

  // Plays from here to `until`, calling fn with each frame's time as it is shown.
  async play(rate, until, fn) {
    const v = this.v, run = this.run;
    v.playbackRate = rate;
    await new Promise((done) => {
      let timer, over = false;
      const stop = () => { over = true; clearTimeout(timer); v.removeEventListener('ended', stop); done(); };
      const alive = () => { clearTimeout(timer); timer = setTimeout(stop, 1500); };
      const tick = (_, m) => {
        if (over) return;
        if (this.run !== run) return stop();
        alive(); fn(m.mediaTime);
        if (m.mediaTime >= until) stop(); else v.requestVideoFrameCallback(tick);
      };
      v.addEventListener('ended', stop);
      v.requestVideoFrameCallback(tick);
      alive();
      v.play().catch(stop);
    });
    v.pause(); v.playbackRate = 1;
  }

  // The ball marked in the frame now showing, with how wide it looks, or null.
  sizeBall(diameter) {
    const { W, H, ball } = this, c = document.createElement('canvas'), s = Math.max(60, diameter * 2.5);
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(this.v, 0, 0, W, H);
    const gray = toGray(g.getImageData(0, 0, W, H).data);
    const b = findBall(gray, W, H, { x0: ball.x - s, x1: ball.x + s, y0: ball.y - s, y1: ball.y + s, diameter });
    const wide = b && ballSize(gray, W, H, b);
    return wide ? { ...b, wide } : null;
  }

  // The last frame with the ball still in place. The club can hide it for a while, but
  // only the strike makes it go for good. Null when that can't be told.
  ballLeft(diameter) {
    const { W, H, ball, list } = this, r = diameter * 1.5;
    const found = findBall(this.ref, W, H, { x0: ball.x - r, x1: ball.x + r, y0: ball.y - r, y1: ball.y + r, diameter });
    const b = found || { ...ball, r: diameter / 2, contrast: contrast(this.ref, W, H, ball.x, ball.y, diameter / 2) };
    if (b.contrast < 14) return null;
    let last = -1;
    list.forEach((f, i) => { if (locate(f.gray, W, H, { ...b, ...toFrame(f.move, b.x, b.y, W, H) }, 21)) last = i; });
    // Needs enough flight after it, or this is not the strike.
    if (last < 0 || list[list.length - 1].mt - list[last].mt < 0.7 * this.slow) return null;
    return list[last].mt;
  }

  moveAt(t) {
    return this.list.reduce((a, b) => (!a || Math.abs(b.mt - t) < Math.abs(a.mt - t) ? b : a), null)?.move;
  }
}

// Movement in the busiest parts of the picture beyond what the whole picture shares,
// so a swing counts and a shaking phone does not.
function localMotion(a, b, w, h) {
  const T = 8, cols = Math.floor(w / T), tiles = [];
  for (let y = 0; y + T <= h; y += T) {
    for (let x = 0; x < cols * T; x += T) {
      let e = 0;
      for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) e += Math.abs(a[(y + j) * w + x + i] - b[(y + j) * w + x + i]);
      tiles.push(e / (T * T));
    }
  }
  tiles.sort((p, q) => q - p);
  const n = Math.max(1, Math.round(tiles.length * 0.12));
  return Math.max(0, tiles.slice(0, n).reduce((s, v) => s + v, 0) / n - 2 * tiles[tiles.length >> 1]);
}

// A strike is a sharp sound during the fastest movement in the picture. Sound alone
// picks up the neighbours at a range; movement alone is only good to a few frames.
// Returns the likeliest moments, best first.
export function chooseStrike(sounds, motion) {
  if (!motion.length) return sounds.sort((a, b) => b.score - a.score).slice(0, 4).map((s) => s.t);
  const smooth = motion.map((m) => {
    // Change per second over a window, so that skipped frames don't look like a jump.
    const near = motion.filter((q) => Math.abs(q.t - m.t) < 0.15);
    return { t: m.t, e: near.reduce((s, q) => s + q.e, 0) / Math.max(0.2, near.reduce((s, q) => s + q.dt, 0)) };
  });
  const top = smooth.reduce((a, b) => (b.e > a.e ? b : a));
  const list = sounds.map((s) => {
    const e = Math.max(0, ...smooth.filter((q) => Math.abs(q.t - s.t) < 0.12).map((q) => q.e)) / (top.e || 1);
    return { t: s.t, e, score: e ** 4 * Math.log10(1 + s.score) };
  }).filter((s) => s.e > 0.35).sort((a, b) => b.score - a.score).slice(0, 3).map((s) => s.t);
  if (!list.some((t) => Math.abs(t - top.t) < 0.3)) list.push(top.t);
  return list;
}

// Sharp sounds in the file: [{ t, score }], where score is how far each stands out.
async function strikeSounds(file) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || file.size > 200e6) return [];
  let ac;
  try {
    ac = new AC();
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    const d = buf.getChannelData(0), n = Math.round(buf.sampleRate * 0.004), e = [];
    for (let i = 0; i + n < d.length; i += n) {
      let s = 0;
      for (let k = i + 1; k < i + n; k++) s += (d[k] - d[k - 1]) ** 2; // favours a click over wind
      e.push(s);
    }
    const usual = [...e].sort((a, b) => a - b)[e.length >> 1] + 1e-7;
    const out = [];
    for (let i = 12; i < e.length; i++) {
      let quiet = usual;
      for (let k = i - 12; k < i - 1; k++) quiet += e[k] / 11;
      const score = e[i] / quiet, t = (i * n) / buf.sampleRate, last = out[out.length - 1];
      if (score < 6) continue;
      if (last && t - last.t < 0.08) { if (score > last.score) Object.assign(last, { t, score }); } else out.push({ t, score });
    }
    return out;
  } catch { return []; } finally { ac?.close?.(); }
}
