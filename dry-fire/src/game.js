// The game itself. It knows nothing about graphics, sound or headsets: it takes input, and emits events that those react to.
//   setup {targets, dist}   settings        change (something shown on a panel is different)
//   status {state, note}    shot {hit, kind, dist, last}    empty    reload {ms}    reloaded    clear
import { CONFIG, YARD } from './config.js';
import { Emitter } from './events.js';
import { Run, Trace, hitTest, pullMovement } from './rules.js';

/** Saved settings can be missing, old or damaged, so keep only what is still valid. */
export function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}, d = CONFIG.defaults, align = {}, best = {};
  for (const hand of ['left', 'right']) {
    const q = s.align?.[hand];
    if (Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && Math.abs(Math.hypot(...q) - 1) < 0.01) align[hand] = q;
  }
  for (const [k, v] of Object.entries(s.best ?? {})) if (Number.isFinite(v) && v > 0) best[k] = v;
  return {
    drill: CONFIG.drills.some((x) => x.id === s.drill) ? s.drill : d.drill,
    yards: CONFIG.yards.includes(s.yards) ? s.yards : d.yards,
    sight: ['irons', 'dot'].includes(s.sight) ? s.sight : d.sight,
    align, best,
  };
}

export class Game extends Emitter {
  constructor(saved, random = Math.random) {
    super();
    this.settings = cleanSettings(saved); this.random = random; this.trace = new Trace();
    this.mode = 'idle'; // idle, playing or aligning
    this.#fresh();
  }
  get drill() { return CONFIG.drills.find((d) => d.id === this.settings.drill); }
  get dist() { return this.settings.yards * YARD; }
  get timed() { return this.drill.id !== 'practice'; }
  /** While the clock matters, menus ignore the gun. */
  get busy() { return this.mode === 'playing' && (this.run.state === 'standby' || this.run.state === 'live'); }
  get best() { return this.settings.best[this.#bestKey]; }
  get #bestKey() { return `${this.settings.drill}-${this.settings.yards}`; }

  /** Clears everything that belongs to the last attempt, so nothing leaks into the next one. */
  #fresh() {
    this.run = null; this.lastShot = this.settleAt = this.wanted = this.reloadAt = this.lostAt = null;
    this.readyAt = 0; this.rounds = CONFIG.gun.magazine; this.practice = []; this.trace.clear();
  }
  #status(note, state = this.run?.state ?? this.mode) { this.note = note; this.emit('status', { state, note }); this.emit('change'); }

  configure(change) {
    this.settings = cleanSettings({ ...this.settings, ...change });
    this.mode = 'idle'; this.#fresh();
    this.emit('settings', this.settings); this.emit('setup', { targets: this.drill.targets, dist: this.dist });
    this.#status(this.timed ? 'Press Start' : 'Range is hot');
  }
  setAlign(hand, q) { this.settings.align[hand] = q; this.emit('settings', this.settings); }
  align() { this.mode = 'idle'; this.#fresh(); this.mode = 'aligning'; this.#status('Aim at the dot'); }
  start() {
    if (!this.timed) return;
    this.mode = 'playing'; this.#fresh(); this.run = new Run(this.drill, this.random);
    this.emit('reloaded'); this.#status('Lower the gun');
  }
  /** Safe to call at any time, in any mode. */
  stop(note = this.timed ? 'Press Start' : 'Range is hot') {
    if (this.mode === 'idle') return;
    this.mode = 'idle'; this.wanted = null;
    if (!this.run?.over) this.run = null;
    this.#status(note);
  }
  clear() { this.mode = 'idle'; this.#fresh(); this.emit('clear'); this.emit('reloaded'); this.#status('Range is hot'); }

  /** Pulls are remembered briefly, so one made while the slide cycles or a reload finishes still counts. */
  trigger(now) { if (this.mode !== 'aligning') this.wanted = now; }
  reload(now) {
    if (this.reloadAt || this.rounds === CONFIG.gun.magazine || this.mode === 'aligning') return;
    this.reloadAt = now + CONFIG.gun.reload; this.emit('reload', { ms: CONFIG.gun.reload });
  }

  /** Once a frame. aim: where the gun points on the target line (or null). auto: no headset, so nothing to lower. */
  update(now, { aim, lowered, tracked = true, auto = false }) {
    if (tracked) this.lostAt = null;
    else if (this.busy && now - (this.lostAt ??= now) > CONFIG.run.trackingGrace) return this.stop('Lost the controller');
    if (aim) this.trace.add(now, aim);
    if (this.mode === 'playing') this.#advance(now, lowered || auto, auto);
    if (this.reloadAt && now >= this.reloadAt) { this.reloadAt = null; this.rounds = CONFIG.gun.magazine; this.emit('reloaded'); this.emit('change'); }
    if (this.wanted !== null) this.#tryFire(now, aim, auto);
    if (this.settleAt !== null && now > this.settleAt + CONFIG.trace.after) {
      const path = this.trace.around(this.settleAt);
      this.lastShot = { path, pull: pullMovement(path) }; this.settleAt = null; this.emit('change');
    }
  }
  #advance(now, lowered, auto) {
    if (this.run.over) { if (lowered && now > this.restAt) this.start(); return; }
    const state = this.run.update(now, lowered);
    if (state === 'standby') { this.emit('clear'); this.#status('Stand by'); }
    if (state === 'live') this.#status('Go');
    if (this.run.over) this.#finish(now, auto);
  }
  #tryFire(now, aim, auto) {
    if (now < this.readyAt || this.reloadAt) { if (now - this.wanted > CONFIG.input.buffer) this.wanted = null; return; }
    this.wanted = null;
    if (!this.rounds) return this.emit('empty');
    this.rounds--; this.readyAt = now + CONFIG.gun.cycle;
    const { targets } = this.drill, hit = hitTest(aim, targets, this.run?.down), live = this.run?.state === 'live';
    this.emit('shot', { hit, kind: hit && targets[hit.target].kind, dist: this.dist, last: !this.rounds, live });
    if (!this.timed) this.practice.push({ hit });
    if (live || !this.timed) this.settleAt = now;
    if (this.run && !this.run.over) { this.run.shot(now, hit); if (this.run.over) return this.#finish(now, auto); }
    this.emit('change');
  }
  #finish(now, auto) {
    this.restAt = now + CONFIG.run.rest;
    let note = 'Too early';
    if (this.run.state === 'done') {
      const { factor } = this.run.result(), record = factor > (this.best ?? 0);
      note = record ? 'New best' : 'Done';
      if (record) { this.settings.best[this.#bestKey] = factor; this.emit('settings', this.settings); }
    }
    if (auto) this.mode = 'idle';
    this.#status(note);
  }
}
