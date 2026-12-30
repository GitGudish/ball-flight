import { toGray, anchors, cameraMove, median, blobs, findBall, ballSize, locate, toFrame, toRef, NONE } from './detect.js';

const PRE = 0.45, POST = 1.4; // seconds kept before and after the strike
const pause = () => new Promise((r) => setTimeout(r, 0));

// Phones often open the camera at 30 frames a second even when 60 was asked for as a
// preference, so insist, and keep what we have if the phone refuses. Faster than 60 would
// arrive quicker than a page can read full pictures.
async function tune(track) {
  if (!track?.applyConstraints) return;
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const now = track.getSettings?.() || {};
  if (!(now.frameRate >= 50)) await track.applyConstraints({ ...size, frameRate: { min: 50, ideal: 60 } }).catch(() => {});
  // A few phones only reach 60 by dropping to a small picture, which would lose the ball.
  const got = track.getSettings?.() || {};
  if (got.width && Math.min(got.width, got.height) < 720) await track.applyConstraints({ ...size, frameRate: { ideal: 30 } }).catch(() => {});
}

// A camera frame may arrive lying on its side. Compares it with what the page shows and
// gives the quarter turn that matches, or null when that isn't clear.
export function findTurn(raw, w, h, shown, W, H) {
  const N = 40, turns = w === W && h === H ? [0, 180] : w === H && h === W ? [90, 270] : [];
  const pick = (fn) => Array.from({ length: N * N }, (_, i) => fn(((i % N) + 0.5) / N, (((i / N) | 0) + 0.5) / N));
  const get = (g, gw, gh, x, y) => { // a small average, as the two pictures are not the same instant
    let s = 0;
    for (const j of [-6, 0, 6]) for (const i of [-6, 0, 6]) s += g[Math.max(0, Math.min(gh - 1, Math.round(y * gh) + j)) * gw + Math.max(0, Math.min(gw - 1, Math.round(x * gw) + i))];
    return s;
  };
  const even = (a) => { const m = a.reduce((x, y) => x + y) / a.length, sd = Math.sqrt(a.reduce((q, v) => q + (v - m) ** 2, 0)) || 1; return a.map((v) => (v - m) / sd); };
  const goal = even(pick((x, y) => get(shown, W, H, x, y)));
  const from = { 0: (x, y) => [x, y], 180: (x, y) => [1 - x, 1 - y], 90: (x, y) => [y, 1 - x], 270: (x, y) => [1 - y, x] };
  const fits = turns.map((turn) => {
    const v = even(pick((x, y) => get(raw, w, h, ...from[turn](x, y))));
    return { turn, c: v.reduce((q, a, i) => q + a * goal[i], 0) };
  }).sort((a, b) => b.c - a.c);
  return fits.length && fits[0].c > 0.7 && fits[0].c - fits[1].c > 0.15 ? fits[0].turn : null;
}

// Watches the camera and microphone. Finds the ball in the box, follows it and the target
// as the phone sways, waits for a sharp sound after which the ball is gone, then hands
// over the frames around the strike.
export class Live {
  // What the camera is really delivering: picture lines, and frames read per second.
  get quality() {
    const r = this.ring, span = r.length > 8 ? r[r.length - 1].now - r[0].now : 0;
    return span > 0.25 ? { lines: Math.min(this.v.videoWidth, this.v.videoHeight), fps: (r.length - 1) / span, camera: Math.round(this.track?.getSettings?.().frameRate || 0), direct: this.direct } : null;
  }

  constructor(video, on) {
    this.v = video; this.on = on; // on: { state(name), frame(), strike(shot) }
    this.canvas = document.createElement('canvas');
    this.g = this.canvas.getContext('2d', { willReadFrequently: true });
    this.state = 'off'; this.pool = []; this.ring = [];
  }

  async start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.stop();
    const run = this.run = {};
    this.ac = new AC(); // must be created inside the tap for iOS to allow sound
    this.set('starting');
    let stream;
    try {
      const ask = (frameRate) => navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      // Insisting from the start lets the phone pick a camera mode that can do 60.
      stream = await ask({ min: 50, ideal: 60 }).catch((e) => {
        if (e.name !== 'OverconstrainedError') throw e;
        return ask({ ideal: 60 });
      });
    } catch (e) { if (this.run === run) this.stop(); throw e; }
    if (this.run !== run) { stream.getTracks().forEach((t) => t.stop()); return; }
    await tune(stream.getVideoTracks()[0]);
    if (this.run !== run) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.stream = stream; this.track = stream.getVideoTracks()[0];
    this.v.srcObject = stream;
    await this.v.play();
    if (this.run !== run) return;
    await this.ac.resume();
    this.ear = this.ac.createAnalyser();
    this.ear.fftSize = 8192;
    this.ac.createMediaStreamSource(stream).connect(this.ear);
    // Safari only runs audio that leads somewhere, so end in a silent output.
    const mute = this.ac.createGain();
    mute.gain.value = 0;
    this.ear.connect(mute).connect(this.ac.destination);
    this.pcm = new Float32Array(this.ear.fftSize);
    this.heardTo = this.ac.currentTime; this.noise = 0;
    navigator.wakeLock?.request('screen').then((l) => { if (this.run === run) this.lock = l; else l.release(); }, () => {});
    this.reset();
    this.readDirect(run);
    const tick = (now, m) => {
      if (this.run !== run) return;
      if (this.direct && performance.now() - this.heard > 700) this.direct = false; // it dried up
      if (!this.direct) this.frame(now, m);
      this.next(tick);
    };
    this.next(tick);
  }

  // Where the browser allows it, take frames from the camera in a worker. The page's own
  // reading goes on until those are arriving the right way up, and takes over if they stop.
  readDirect(run) {
    this.direct = false; this.turn = null;
    if (!window.Worker || !this.track) return;
    let worker;
    try {
      worker = new Worker(new URL('./reader.js', import.meta.url));
      const track = this.track.clone();
      if (window.MediaStreamTrackProcessor) {
        const frames = new MediaStreamTrackProcessor({ track, maxBufferSize: 3 }).readable;
        this.copy = track;
        worker.postMessage({ frames }, [frames]);
      } else worker.postMessage({ track }, [track]); // Safari makes the reader inside the worker
    } catch { worker?.terminate(); this.copy?.stop(); this.copy = null; return; }
    this.worker = worker;
    worker.onerror = () => { this.direct = false; };
    worker.onmessage = ({ data: d }) => {
      if (this.run !== run) return;
      if (d.failed) { this.direct = false; return; }
      this.heard = performance.now();
      const kept = this.takeDirect(d), spare = this.pool.splice(0);
      if (!kept) spare.push(d.gray);
      worker.postMessage({ done: true, spare }, spare.map((b) => b.buffer));
    };
  }

  // True if the frame's memory was kept.
  takeDirect({ gray, w, h, t }) {
    const last = this.ring[this.ring.length - 1];
    if (!this.direct) {
      // Only change over between shots, and with a picture from the page to compare with.
      if (!last || this.click || !['placing', 'ready'].includes(this.state) || this.v.videoWidth !== this.W) return false;
      if (this.turn === null) {
        if (this.heard - (this.tried || 0) < 300) return false;
        this.tried = this.heard;
        this.turn = findTurn(gray, w, h, last.gray, this.W, this.H);
        if (this.turn) this.worker.postMessage({ turn: this.turn });
        if (this.turn !== 0) return false;
      }
      if (w !== this.W || h !== this.H) return false; // sent before it was told to turn
      this.pool.push(...this.ring.splice(0).map((f) => f.gray)); // the two clocks differ
      this.direct = true;
    }
    if (w !== this.v.videoWidth || h !== this.v.videoHeight) { // the phone was turned
      this.direct = false; this.turn = null;
      this.worker.postMessage({ turn: 0 });
      return false;
    }
    const now = performance.now() / 1000, click = this.listen(now);
    if (['striking', 'done'].includes(this.state)) return false;
    this.take(gray, t, now, click);
    return true;
  }

  next(fn) {
    if (this.v.requestVideoFrameCallback) this.v.requestVideoFrameCallback(fn);
    else requestAnimationFrame((n) => fn(n, {}));
  }

  stop() {
    this.run = null;
    if (this.worker) { const w = this.worker; w.postMessage({ stop: true }); setTimeout(() => w.terminate(), 300); }
    this.copy?.stop();
    this.worker = this.copy = this.track = null; this.direct = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.v.srcObject = null;
    this.ac?.close().catch(() => {});
    this.lock?.release().catch(() => {});
    this.stream = this.ac = this.ear = this.lock = null;
    this.ring = []; this.pool = [];
    this.set('off');
  }

  set(s) { if (this.state !== s) { this.state = s; this.on.state(s); } }

  // Look for a ball again, ready for the next shot.
  reset() {
    this.near = null; this.sizes = [];
    this.ball = this.aim = this.maybe = this.click = this.base = null;
    this.pool.push(...this.ring.map((f) => f.gray)); this.ring = [];
    this.last = 0; this.n = 0;
    this.set('placing');
  }

  beep(hz, len = 0.12) {
    if (!this.ac) return;
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.frequency.value = hz; o.connect(g).connect(this.ac.destination);
    g.gain.setValueAtTime(0.25, this.ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ac.currentTime + len);
    o.start(); o.stop(this.ac.currentTime + len);
    this.deafUntil = this.ac.currentTime + len + 0.25; // don't react to our own sound
  }

  // Time (performance.now seconds) of a sharp click since the last call, else null.
  listen(now) {
    const rate = this.ac.sampleRate, at = this.ac.currentTime;
    const fresh = Math.min(this.pcm.length, Math.floor((at - this.heardTo) * rate));
    const n = Math.round(rate * 0.004);
    if (fresh < n) return null;
    this.heardTo = at;
    this.ear.getFloatTimeDomainData(this.pcm);
    let hit = null, top = 0;
    for (let i = this.pcm.length - fresh; i + n <= this.pcm.length; i += n) {
      let e = 0;
      for (let k = i + 1; k < i + n; k++) e += (this.pcm[k] - this.pcm[k - 1]) ** 2; // favours a click over wind
      e /= n;
      if (e > 1e-5 && e > this.noise * 15 && e > top) { top = e; hit = now - (this.pcm.length - i) / rate; }
      this.noise += (Math.min(e, this.noise * 4 + 1e-7) - this.noise) * 0.02;
    }
    return at < (this.deafUntil || 0) ? null : hit;
  }

  frame(nowMs, meta) {
    const now = nowMs / 1000, v = this.v;
    const click = this.listen(now);
    if (!v.videoWidth || ['striking', 'done'].includes(this.state)) return;
    const k = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
    const W = Math.round(v.videoWidth * k), H = Math.round(v.videoHeight * k);
    if (W !== this.W || H !== this.H) { // first frame, or the phone was turned
      this.W = this.canvas.width = W; this.H = this.canvas.height = H;
      this.ring = []; this.pool = []; this.reset();
    }
    // The camera's own timestamp is steadier than the time the page was told about it.
    const t = meta.captureTime ? meta.captureTime / 1000 : meta.mediaTime || now;
    if (this.ring.length && t <= this.ring[this.ring.length - 1].t) return;

    this.g.drawImage(v, 0, 0, W, H);
    const gray = toGray(this.g.getImageData(0, 0, W, H).data, this.pool.pop() || new Uint8Array(W * H));
    this.take(gray, t, now, click);
  }

  take(gray, t, now, click) {
    const { W, H } = this, f = { t, now, gray, seen: false, ball: null, aim: null };
    this.ring.push(f);
    while (!this.click && now - this.ring[0].now > PRE + 0.4) this.pool.push(this.ring.shift().gray);
    this.n++;

    const box = this.on.box(W, H);
    if (this.ball) this.follow(f, now);
    if (!this.ball && this.n % 4 === 0) this.look(gray, now, box);

    if (this.state === 'ready') {
      if (!this.click && click) {
        this.click = click;
        this.still.getContext('2d').drawImage(this.v, 0, 0, this.W, this.H); // a colour picture to draw on
      }
      if (this.click) this.judge(now);
    }
    this.on.frame();
  }

  // Keeps hold of ball and target while the phone moves.
  follow(f, now) {
    const { W, H } = this, b = this.base;
    const move = cameraMove(b.gray, b.spots, f.gray, W, H, b.move);
    if (move.ok) { b.move = move; this.steady = now; }
    else if (now - this.steady > 1 && !this.click) return this.reset(); // pointed somewhere else
    this.aim = f.aim = toFrame(b.move, b.aim.x, b.aim.y, W, H);
    // The ball is much nearer than the horizon, so it slides a little against it.
    const guess = toFrame(b.move, b.ball.x, b.ball.y, W, H);
    const where = { ...this.ball, x: guess.x + b.slip.x, y: guess.y + b.slip.y };
    // A close look is quick; look wider only if that fails, and not while a strike is judged.
    const at = locate(f.gray, W, H, where, 9) || (!this.click && this.n % 2 ? locate(f.gray, W, H, where, 24) : null);
    if (at) {
      b.slip = { x: at.x - guess.x, y: at.y - guess.y };
      f.seen = true; f.ball = at; this.last = now;
      if (!this.click && this.n % 5 === 0) this.measure(f.gray, { ...this.ball, ...at }, now);
    }
    Object.assign(this.ball, at || { x: guess.x + b.slip.x, y: guess.y + b.slip.y });
    if (!this.click && (Math.abs(b.move.dx) > 30 || Math.abs(b.move.dy) > 30 || Math.abs(b.move.a) > 0.03)) this.rebase(f.gray);
  }

  // Measure movement from this picture from now on.
  rebase(gray) {
    const { x, y } = this.ball;
    this.base = { gray: gray.slice(), spots: anchors(gray, this.W, this.H, this.aim.y), move: NONE, aim: { ...this.aim }, ball: { x, y }, slip: { x: 0, y: 0 } };
  }

  setAim(p) {
    this.aim = p;
    this.base.aim = toRef(this.base.move, p.x, p.y, this.W, this.H);
  }

  // The player touched a ball. False if there is none there.
  pick(p) {
    const f = this.ring[this.ring.length - 1], box = f && this.on.box(this.W, this.H);
    if (!box || !['placing', 'ready'].includes(this.state) || this.click) return false;
    const s = Math.max(45, box.diameter * 3);
    const b = findBall(f.gray, this.W, this.H, { x0: p.x - s, x1: p.x + s, y0: p.y - s, y1: p.y + s, diameter: box.diameter });
    if (b) this.lockOn(b, f, this.aim);
    return Boolean(b);
  }

  // Lock on once a ball has been held in the box, and the phone pointed, for a moment.
  look(gray, now, box) {
    const b = box && findBall(gray, this.W, this.H, box);
    const same = b && this.maybe && Math.hypot(b.x - this.maybe.x, b.y - this.maybe.y) < 14
      && Math.hypot(b.x - this.maybe.x0, b.y - this.maybe.y0) < 40;
    if (!b) { this.maybe = null; return; }
    this.measure(gray, b, now);
    if (!same) { this.maybe = { x: b.x, y: b.y, x0: b.x, y0: b.y, since: now }; return; }
    this.maybe.x = b.x; this.maybe.y = b.y;
    if (now - this.maybe.since >= 0.7) this.lockOn(b, this.ring[this.ring.length - 1]);
  }

  // Keeps the ball's apparent width up to date, steadied over the last few looks.
  measure(gray, b, now) {
    const wide = ballSize(gray, this.W, this.H, b);
    if (!wide) return;
    if (this.near && now - this.near.now > 1) this.sizes = [];
    this.sizes.push(wide);
    if (this.sizes.length > 9) this.sizes.shift();
    this.near = { x: b.x, y: b.y, now, wide: [...this.sizes].sort((p, q) => p - q)[this.sizes.length >> 1] };
    if (this.ball) this.ball.r = wide / 2; // the phone may be moving closer
  }

  lockOn(b, f, aim = null) {
    this.ball = b; this.maybe = null; this.last = this.steady = f.now;
    this.aim = aim || this.on.aim(this.W, this.H);
    this.rebase(f.gray);
    this.measure(f.gray, b, f.now);
    f.seen = true; f.ball = { x: b.x, y: b.y }; f.aim = { ...this.aim };
    this.still = document.createElement('canvas');
    this.still.width = this.W; this.still.height = this.H;
    this.still.getContext('2d').drawImage(this.v, 0, 0, this.W, this.H);
    const first = this.state !== 'ready';
    this.set('ready');
    if (first) this.beep(880);
  }

  judge(now) {
    const c = this.click;
    if (now - c < 0.35) return;
    // Neighbours' shots and practice swings leave the ball where it was. The club also
    // hides the ball at address, so it must have been in view shortly before.
    const before = this.ring.some((f) => f.seen && f.now > c - PRE && f.now < c + 0.2);
    const after = this.ring.some((f) => f.seen && f.now > c + 0.2);
    if (!before || after) { this.click = null; return; }
    if (now - c < POST) return;
    let i = -1;
    this.ring.forEach((f, k) => { if (f.seen) i = k; });
    const impact = (this.ring[i].t + this.ring[Math.min(i + 1, this.ring.length - 1)].t) / 2;
    this.set('striking');
    const { gray: ref, ball, aim } = this.ring[i];
    this.on.strike({ impact, frames: this.ring, from: i, ball, aim, wide: this.near?.wide, ref, still: this.still, W: this.W, H: this.H });
  }
}

// Turns the frames around a strike into lists of small moving blobs for the fit.
// All positions are given in the reference frame, where ball and target were marked.
export async function findBlobs({ impact, frames, from, ref, W, H, ball, aim }, onProgress) {
  if (!frames[0].move) alignAll(frames, ref, W, H, aim.y, from);
  const pick = [-0.25, 0.35, 0.7, 1, 1.25].map((d) => frames.reduce((a, b) =>
    (Math.abs(b.t - impact - d) < Math.abs(a.t - impact - d) ? b : a)));
  const bg = median(pick.map((f) => f.gray), pick.map((f) => f.move), W, H);
  const after = frames.filter((f) => f.t > impact && f.t < impact + 1.5), out = [];
  for (const f of after) {
    const found = blobs(f.gray, bg, W, H, f.move, { below: Math.round(ball.y) + 10 });
    out.push({ t: f.t - impact, blobs: found.map((b) => ({ x: b.x + 0.5, y: b.y + 0.5 })) });
    onProgress(out.length / after.length);
    await pause();
  }
  return out;
}

// Works outward from frame `from`, which is `ref` itself when given.
export function alignAll(frames, ref, W, H, horizon, from = null) {
  const spots = anchors(ref, W, H, horizon), k = from ?? 0;
  const first = from === null ? null : NONE;
  let move = first;
  for (let i = k; i < frames.length; i++) frames[i].move = move = cameraMove(ref, spots, frames[i].gray, W, H, move);
  move = frames[k].move;
  for (let i = k - 1; i >= 0; i--) frames[i].move = move = cameraMove(ref, spots, frames[i].gray, W, H, move);
}
