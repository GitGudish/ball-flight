// The menu, the results board and the status sign. Each draws only when marked dirty, and at most one is drawn per frame.
import { CanvasTexture, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, CircleGeometry, ShaderMaterial, Color, Vector2, Vector3 } from 'three';
import { CONFIG } from './config.js';
import { box, detail, merged } from './draw.js';
import { CUT, shapeOf } from './rules.js';

const T = CONFIG.theme, FONT = 'Inter, Roboto, system-ui, sans-serif', INCH = 0.0254;

/** A rounded outline laid over the button you point at, so pointing never redraws the board. */
const highlight = () => new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { size: { value: new Vector2() }, ink: { value: new Color().setStyle(T.accent, '') } },
  vertexShader: 'varying vec2 p; uniform vec2 size; void main(){ p = position.xy * size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform vec2 size; uniform vec3 ink; varying vec2 p;
    void main(){ vec2 q = abs(p) - size * .5 + 16.; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 16.; float soft = max(fwidth(d), 1.), line = smoothstep(-5. - soft, -5., d);
      gl_FragColor = vec4(mix(ink, vec3(1.), line), mix(.14, .9, line) * (1. - smoothstep(-soft, 0., d))); }`,
}));

class Board extends Group {
  buttons = []; dirty = true; #over = null;
  #inv = new Matrix4(); #o = new Vector3(); #d = new Vector3();
  constructor(w, h, metres) {
    super();
    const c = document.createElement('canvas'); c.width = w * detail.panels; c.height = h * detail.panels;
    this.g = c.getContext('2d'); this.g.scale(detail.panels, detail.panels); this.map = new CanvasTexture(c); this.map.colorSpace = SRGBColorSpace; this.map.anisotropy = 8;
    Object.assign(this, { w, h, mw: metres, mh: (metres * h) / w });
    this.add(new Mesh(new PlaneGeometry(this.mw, this.mh), new MeshBasicMaterial({ map: this.map, toneMapped: false, fog: false })));
    this.cursor = new Mesh(new CircleGeometry(0.007, 20), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); this.cursor.visible = false; this.glow = highlight(); this.glow.visible = false; this.add(this.cursor, this.glow);
  }
  /** A metal case, with an optional pole down to the floor. */
  mount(pole = 0) {
    const { mw, mh } = this, parts = [box('#1d2126', mw + 0.05, mh + 0.05, 0.03, 0, 0, -0.018), box('#f0b43c', mw + 0.05, 0.006, 0.032, 0, -mh / 2 - 0.022, -0.018)];
    if (pole) parts.push(box('#2b3036', 0.06, pole, 0.05, 0, -mh / 2 - pole / 2, -0.05), box('#1a1d21', 0.4, 0.03, 0.3, 0, -mh / 2 - pole + 0.015, -0.05));
    this.add(merged(parts, new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 })));
    return this.settle();
  }
  /** Call after moving the board, so aiming at it still works. */
  settle() { this.updateMatrixWorld(true); this.#inv.copy(this.matrixWorld).invert(); return this; }
  /** Stand beside the player, wherever they have got to. */
  placeBy({ x, z }) { this.position.x = this.home.x + x; this.position.z = this.home.z + z; this.settle(); }
  /** The button under a ray, undefined for blank space, or null when the ray misses the board. */
  aim(origin, dir) {
    const o = this.#o.copy(origin).applyMatrix4(this.#inv), d = this.#d.copy(dir).transformDirection(this.#inv), t = -o.z / d.z;
    const x = o.x + d.x * t, y = o.y + d.y * t, on = d.z < 0 && t > 0 && Math.abs(x) < this.mw / 2 && Math.abs(y) < this.mh / 2;
    this.cursor.visible = on; if (!on) return null;
    this.cursor.position.set(x, y, 0.003);
    const px = (x / this.mw + 0.5) * this.w, py = (0.5 - y / this.mh) * this.h;
    return this.buttons.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
  }
  /** Returns true when a different button is now under the pointer. */
  setHover(b) {
    if (b === this.#over) return false;
    const moved = !!b && b.id !== this.#over?.id, k = this.mw / this.w; this.#over = b; this.glow.visible = !!b;
    if (b) { this.glow.position.set((b.x + b.w / 2 - this.w / 2) * k, (this.h / 2 - b.y - b.h / 2) * k, 0.0015); this.glow.scale.set(b.w * k, b.h * k, 1); this.glow.material.uniforms.size.value.set(b.w, b.h); }
    return moved;
  }
  render(...data) { this.dirty = false; this.buttons = []; this.rect(0, 0, this.w, this.h, T.bg, 0); this.draw(...data); this.map.needsUpdate = true; }

  rect(x, y, w, h, fill, r = 18) { const g = this.g; g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }
  text(s, x, y, size = 32, colour = T.text, { weight = 500, align = 'left' } = {}) { const g = this.g; g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; g.fillStyle = colour; g.fillText(s, x, y); return g.measureText(s).width; }
  button(id, x, y, w, h, act, { on = false, primary = false, label = id, tag, stack } = {}) {
    const solid = primary || on; this.rect(x, y, w, h, solid ? T.accent : T.card, 16);
    const colour = solid ? T.onAccent : T.text, mid = y + h / 2 + 12;
    if (stack) { this.text(label, x + 24, y + 36, 32, colour, { weight: 650 }); this.text(stack, x + 24, y + 66, 25, solid ? T.onAccent : T.dim); }
    else if (tag) { this.text(label, x + 28, mid, 36, colour, { weight: 650 }); this.text(tag, x + w - 28, mid - 1, 30, solid ? T.onAccent : T.dim, { align: 'right' }); }
    else this.text(label, x + w / 2, mid, primary ? 42 : 34, colour, { weight: primary ? 750 : 600, align: 'center' });
    this.buttons.push({ id, x, y, w, h, act });
  }
}

export class Menu extends Board {
  constructor(actions) { super(1024, 1024, 1.0); this.actions = actions; this.position.set(-1.3, 1.42, -1.3); this.lookAt(0, 1.42, 0); this.mount(0.92); this.home = this.position.clone(); }
  draw(game) {
    const { settings: s, mode } = game, a = this.actions, X = 56, W = 912;
    if (mode === 'aligning') return game.step === 'fit' ? this.fit(X, W, a) : this.steps(X, W, game.step);
    this.text('Range', X, 100, 52, T.text, { weight: 750 });
    const { fps, lowest } = a.speed(); if (fps) { this.text(`${fps} fps`, X + 180, 78, 26, T.dim); this.text(`lowest ${lowest}`, X + 180, 108, 24, T.dim); }
    this.button('graphics', X + 456, 48, 456, 68, a.quality, { label: `Graphics: ${a.qualityName()}` });
    Object.entries(CONFIG.venues).forEach(([id, v], i) => this.button(id, X + i * 184, 134, 176, 76, () => a.configure({ venue: id }), { on: id === s.venue, label: v.name }));
    CONFIG.drills.filter((d) => !d.outdoors || CONFIG.venues[s.venue].outdoors).forEach((d, i) => this.button(d.id, X + (i % 2) * 462, 226 + Math.floor(i / 2) * 86, 450, 78, () => a.configure({ drill: d.id }), { on: d.id === s.drill, label: d.name, stack: d.tag }));
    const gap = 12, w = (W - gap * 5) / 6;
    if (game.drill.stage) { this.text(game.drill.brief, X, 696, 31); this.text('Walk, or push the thumbstick to move.', X, 736, 27, T.dim); }
    else CONFIG.yards.forEach((y, i) => this.button(`${y} yd`, X + i * (w + gap), 670, w, 78, () => a.configure({ yards: y }), { on: y === s.yards }));
    this.button('Iron sights', X, 766, 296, 78, () => a.sight('irons'), { on: s.sight === 'irons' });
    this.button('Red dot', X + 308, 766, 296, 78, () => a.sight('dot'), { on: s.sight === 'dot' });
    this.button('Set up gun', X + 616, 766, 296, 78, a.align);
    if (!game.timed) this.button('Clear target', X, 872, W, 104, a.clear, { primary: true });
    else if (mode === 'playing') this.button('Stop', X, 872, W, 104, a.stop, { primary: true });
    else this.button('Start', X, 872, W, 104, a.start, { primary: true });
  }
  /** Nothing to press here: until the gun is lined up, it may not even point forwards. */
  steps(X, W, step) {
    this.text('Set up your gun', X, 112, 56, T.text, { weight: 750 });
    [['trigger', 'Pull the trigger three times', 'Pull all the way, then let go. The game learns your trigger.'], ['aim', 'Aim at the blue dot and pull', 'Hold it like a pistol. The gun lines up with your hand.'], ['fit', 'Check the fit', 'Move the gun if it does not sit where your hand is.']].forEach(([id, title, more], i) => {
      const y = 190 + i * 200, on = id === step; this.rect(X, y, W, 176, on ? T.accent : T.card); const ink = on ? T.onAccent : T.text;
      this.text(String(i + 1), X + 60, y + 106, 56, ink, { weight: 750, align: 'center' }); this.text(title, X + 120, y + 78, 40, ink, { weight: 700 }); this.text(more, X + 120, y + 126, 27, on ? T.onAccent : T.dim);
    });
    this.text('Works with a bare controller or one in a pistol handset.', X, 860, 30, T.dim);
  }
  fit(X, W, a) {
    const step = CONFIG.input.offsetStep, w = (W - 24) / 3;
    this.text('Check the fit', X, 104, 56, T.text, { weight: 750 });
    this.text('Off target? Aim at the blue dot and pull again.', X, 156, 30, T.dim); this.text('The thumbstick makes small changes to the angle.', X, 196, 30, T.dim);
    this.text('Move the gun', X, 270, 34, T.text, { weight: 650 });
    [['Up', 1, 1], ['Forward', 2, -1], ['Left', 0, -1], ['Down', 1, -1], ['Back', 2, 1], ['Right', 0, 1]].forEach(([name, axis, way], i) => this.button(name, X + (i % 3) * (w + 12), 294 + Math.floor(i / 3) * 112, w, 100, () => a.nudge(axis, way * step)));
    this.text('Trigger', X, 578, 34, T.text, { weight: 650 }); this.text(`Fires ${Math.round(a.fireAt() * 100)}% of the way through the pull`, X + W, 578, 28, T.dim, { align: 'right' });
    this.button('Lighter', X, 602, W / 2 - 6, 100, () => a.weight(-CONFIG.input.trigger.step)); this.button('Heavier', X + W / 2 + 6, 602, W / 2 - 6, 100, () => a.weight(CONFIG.input.trigger.step));
    this.button('Start over', X, 850, 280, 118, a.forgetFit); this.button('Done', X + 304, 850, 608, 118, a.stop, { primary: true });
  }
}

export class Results extends Board {
  constructor() { super(1024, 1024, 1.0); this.position.set(1.3, 1.42, -1.3); this.lookAt(0, 1.42, 0); this.mount(0.92); this.home = this.position.clone(); }
  draw(game) {
    const X = 56, W = 912, { drill, run, lastShot } = game, shots = game.timed ? run?.shots ?? [] : game.practice, r = game.timed && shots.length ? run.result() : null;
    this.text(drill.name, X, 104, 52, T.text, { weight: 750 }); this.text(drill.stage ? drill.tag : `${game.settings.yards} yards`, X + W, 104, 34, T.dim, { align: 'right' });
    const average = shots.length ? shots.reduce((n, s) => n + (s.hit?.points ?? 0), 0) / shots.length : 0;
    const hero = game.timed ? r?.factor.toFixed(2) : shots.length ? average.toFixed(1) : null;
    const w = this.text(hero ?? '–', X, 250, 140, hero ? T.text : T.line, { weight: 750 });
    this.text(game.timed ? 'points per second' : 'points per shot', X + w + 24, 248, 32, T.dim);
    if (game.best) { this.text('Best', X + W, 200, 28, T.dim, { align: 'right' }); this.text(game.best.toFixed(2), X + W, 248, 46, T.good, { weight: 700, align: 'right' }); }

    const sec = (v) => (r ? v.toFixed(2) : '–'), split = r?.splits.length ? r.splits.reduce((a, b) => a + b) / r.splits.length : 0;
    const stats = game.timed
      ? [['First shot', sec(r?.first)], ['Total', sec(r?.time)], ['Split', split ? split.toFixed(2) : '–'], ['Points', r ? String(r.points) : '–', (r?.misses || r?.penalties) && T.bad]]
      : [['Shots', String(shots.length)], ['Centre hits', String(shots.filter((s) => s.hit?.points === 5).length)], ['Missed', String(shots.filter((s) => !s.hit).length)], ['Rounds', String(game.rounds)]];
    stats.forEach(([k, v, colour], i) => { const x = X + i * 231; this.rect(x, 292, 219, 124, T.card); this.text(k, x + 22, 336, 28, T.dim); this.text(v, x + 22, 394, 46, colour || T.text, { weight: 700 }); });
    if (game.timed) this.timeline(X, 440, W, 82, r ? shots : []);
    const y = game.timed ? 546 : 440;
    this.hits(X, y, 340, 968 - y, drill, shots); this.steadiness(X + 364, y, 548, 968 - y, lastShot);
  }
  timeline(x, y, w, h, shots) {
    this.rect(x, y, w, h, T.card); this.rect(x + 28, y + h / 2 - 2, w - 56, 4, T.line, 2);
    const end = shots.at(-1)?.t; if (!end) { this.text('Your shots appear here in order', x + w / 2, y + h / 2 - 12, 26, T.dim, { align: 'center' }); return; }
    for (const s of shots) this.rect(x + 28 + (s.t / end) * (w - 56) - 5, y + 18, 10, h - 36, s.hit ? (s.hit.points === 5 ? T.good : s.hit.points < 0 ? T.bad : T.accent) : T.bad, 5);
  }
  /** Targets side by side as they stand, or in a grid for a stage, with every hit marked. */
  hits(x, y, w, h, drill, shots) {
    this.rect(x, y, w, h, T.card); const g = this.g, { targets, stage } = drill, n = targets.length, P = CONFIG.paper, rack = !stage && targets[0].kind === 'plate';
    const cols = stage ? (n > 9 ? 4 : 3) : n, rows = Math.ceil(n / cols), cw = (w - 28) / cols, ch = (h - 28) / rows, k = rack ? (cw - 8) / 0.2 : Math.min((cw - 14) / P.w, (ch - 14) / P.h);
    targets.forEach((t, i) => {
      const cx = x + 14 + cw * ((i % cols) + 0.5), cy = y + 14 + ch * (Math.floor(i / cols) + 0.5), mine = shots.filter((s) => s.hit?.target === i); g.strokeStyle = '#66717d'; g.lineWidth = 2;
      if (t.kind === 'plate') { g.beginPath(); g.arc(cx, cy, (t.r ?? CONFIG.plate.radius) * k, 0, 7); g.fillStyle = mine.length ? T.good : T.line; g.fill(); return; }
      if (t.kind === 'noshoot') { g.fillStyle = '#cfd3cf'; g.fillRect(cx - (P.w * k) / 2, cy - (P.h * k) / 2, P.w * k, P.h * k); }
      else for (const z of [...shapeOf(t).zones].reverse()) {
        g.fillStyle = z.points === 5 ? '#4a4032' : z.points === 3 ? '#3a342b' : '#2d2a26'; const w2 = (z.w * k) / 2, h2 = (z.h * k) / 2, c = t.shape === 'octagon' ? CUT - 1 : 1, y0 = cy - z.y * k;
        g.beginPath(); for (const [px, py] of [[c, 1], [1, c], [1, -c], [c, -1], [-c, -1], [-1, -c], [-1, c], [-c, 1]]) g.lineTo(cx + px * w2, y0 - py * h2); g.closePath(); g.fill(); g.stroke();
      }
      for (const s of mine) { g.fillStyle = s.hit.points < 0 ? '#c8402c' : T.accent; g.beginPath(); g.arc(cx + s.hit.x * k, cy - s.hit.y * k, n > 1 ? 4 : 7, 0, 7); g.fill(); }
    });
  }
  steadiness(x, y, w, h, shot) {
    this.rect(x, y, w, h, T.card); const g = this.g, R = Math.min(120, h / 2 - 34), cx = x + w - R - 32, cy = y + h / 2, end = shot?.path.filter((p) => p.t <= 0).at(-1);
    this.text('Trigger pull', x + 28, y + 56, 34, T.text, { weight: 650 });
    if (!end) { this.text('Fire a shot to see', x + 28, y + 108, 28, T.dim); this.text('how steady it was', x + 28, y + 144, 28, T.dim); }
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fillStyle = T.bg; g.fill(); g.strokeStyle = T.line; g.lineWidth = 3; g.stroke(); g.beginPath(); g.arc(cx, cy, R / 2, 0, 7); g.stroke();
    if (end) {
      g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.lineWidth = 5; g.lineCap = 'round'; const k = R / CONFIG.trace.view;
      for (let i = 1; i < shot.path.length; i++) {
        const [a, b] = [shot.path[i - 1], shot.path[i]]; g.strokeStyle = b.t > 0 ? T.cool : b.t > -CONFIG.trace.pull ? T.bad : T.good;
        g.beginPath(); g.moveTo(cx + (a.x - end.x) * k, cy - (a.y - end.y) * k); g.lineTo(cx + (b.x - end.x) * k, cy - (b.y - end.y) * k); g.stroke();
      }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 7, 0, 7); g.fill();
    }
    g.restore(); if (!end) return;
    if (shot.pull) { this.text(`${((shot.pull.size * shot.dist) / INCH).toFixed(1)} in`, x + 28, y + 122, 56, T.text, { weight: 750 }); this.text(shot.pull.size * shot.dist > INCH / 10 ? shot.pull.direction : 'steady', x + 28, y + 160, 28, T.dim); }
    [['Before', T.good], ['Pull', T.bad], ['After', T.cool]].forEach(([s, c], i) => { const ly = y + h - 112 + i * 38; this.rect(x + 28, ly - 16, 26, 8, c, 4); this.text(s, x + 68, ly, 26, T.dim); });
  }
}

/** Hangs over the targets, so you never look away to know what to do next. */
export class Sign extends Board {
  constructor() {
    super(768, 144, 1.5); this.mount();
    const metal = new MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.6 }), rods = (tall, y) => merged([-1, 1].map((s) => box('#fff', 0.02, tall, 0.02, s * 0.6, y, -0.03)), metal);
    this.stands = { indoor: rods(0.62, 0.45), outdoor: rods(2.6, -1.3) }; this.add(...Object.values(this.stands));
  }
  /** Hung from the ceiling indoors. Outdoors it stands downrange, tall enough to read over the walls. */
  setVenue(id) {
    for (const [k, m] of Object.entries(this.stands)) m.visible = (k === 'indoor') === (id === 'indoor');
    if (id === 'indoor') { this.position.set(0, 2.42, -4.6); this.scale.setScalar(1); } else { this.position.set(0, 5, -13); this.scale.setScalar(2.1); }
    this.settle();
  }
  draw({ note, rounds, run, mode }) {
    const colour = (mode === 'playing' && { standby: T.accent, live: T.good, false: T.bad }[run.state]) || T.text;
    this.rect(24, 36, 10, 72, colour, 5); this.text(note, 60, 94, 62, colour, { weight: 750 });
    if (mode !== 'aligning') this.text(String(rounds), 736, 94, 62, rounds ? T.text : T.bad, { weight: 750, align: 'right' });
  }
}
