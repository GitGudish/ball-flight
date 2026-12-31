// The game itself. It knows nothing about graphics, sound or headsets: it takes input, and emits events that those react to.
//   setup {drill, targets, venue}   settings   change (something shown on a panel is different)   home (return to the start)
//   status {state, note}   shot {surface, hit, x, y, z, dist, last, live, fault}   empty   reload {ms}   reloaded   clear
import { CONFIG, YARD } from './config.js';
import { Emitter } from './events.js';
import { FACTORY, validTrigger } from './trigger.js';
import { Run, Trace, pullMovement, resolveShot } from './rules.js';

/** Saved settings can be missing, old or damaged, so keep only what is still valid. */
export function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}, d = CONFIG.defaults, align = {}, offset = {}, trigger = {}, best = {}, most = CONFIG.input.offsetMax;
  for (const hand of ['left', 'right']) {
    const q = s.align?.[hand];
    if (Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && Math.abs(Math.hypot(...q) - 1) < 0.01) align[hand] = q;
    const o = s.offset?.[hand], t = s.trigger?.[hand];
    if (Array.isArray(o) && o.length === 3 && o.every((v) => Number.isFinite(v) && Math.abs(v) <= most)) offset[hand] = o;
    if (validTrigger(t)) trigger[hand] = { rest: t.rest, peak: t.peak, at: t.at };
  }
  for (const [k, v] of Object.entries(s.best ?? {})) if (Number.isFinite(v) && v > 0) best[k] = v;
  const venue = Object.hasOwn(CONFIG.venues, s.venue) ? s.venue : d.venue, drill = CONFIG.drills.find((x) => x.id === s.drill);
  return {
    venue, drill: drill && (!drill.outdoors || CONFIG.venues[venue].outdoors) ? drill.id : d.drill,
    quality: s.quality === 'auto' || Object.hasOwn(CONFIG.quality, s.quality) ? s.quality : d.quality,
    yards: CONFIG.yards.includes(s.yards) ? s.yards : d.yards,
    sight: ['irons', 'dot'].includes(s.sight) ? s.sight : d.sight,
    align, offset, trigger, best, // the first three fit the gun to each hand
  };
}

export class Game extends Emitter {
  constructor(saved, random = Math.random) {
    super();
    this.settings = cleanSettings(saved); this.random = random; this.trace = new Trace();
    this.mode = 'idle'; // idle, playing or aligning
    this.step = 'trigger'; // while aligning: trigger, then aim, then fit
    this.#fresh();
  }
  get drill() { return CONFIG.drills.find((d) => d.id === this.settings.drill); }
  get dist() { return this.settings.yards * YARD; }
  get timed() { return this.drill.id !== 'practice'; }
  /** While the clock matters, menus ignore the gun. */
  get busy() { return this.mode === 'playing' && (this.run.state === 'standby' || this.run.state === 'live'); }
  get best() { return this.settings.best[this.#bestKey]; }
  get #bestKey() { return this.drill.stage ? this.settings.drill : `${this.settings.drill}-${this.settings.yards}`; }

  /** Clears everything that belongs to the last attempt, so nothing leaks into the next one. */
  #fresh() {
    this.run = null; this.lastShot = this.settleAt = this.wanted = this.reloadAt = this.lostAt = null;
    this.readyAt = 0; this.rounds = CONFIG.gun.magazine; this.practice = []; this.trace.clear();
  }
  #status(note, state = this.run?.state ?? this.mode) { this.note = note; this.emit('status', { state, note }); this.emit('change'); }

  configure(change) {
    this.settings = cleanSettings({ ...this.settings, ...change });
    this.mode = 'idle'; this.#fresh();
    this.targets = this.drill.targets.map((t) => ({ ...t, z: t.z ?? -this.dist }));
    this.emit('settings', this.settings); this.emit('setup', { drill: this.drill, targets: this.targets, venue: this.settings.venue }); this.emit('home');
    this.#status(this.timed ? 'Press Start' : 'Range is hot');
  }
  /** Fits the gun to your hand. The first two steps need no aiming, because in a handset the gun may start out pointing backwards. */
  align() { if (this.busy) return; this.mode = 'aligning'; this.#fresh(); this.step = 'trigger'; this.pulled(0); }
  pulled(n) { if (this.#on('trigger')) this.#status(`Pull trigger: ${n} of ${CONFIG.input.trigger.pulls}`); }
  learned(hand, trigger) { if (this.#on('trigger')) { this.step = 'aim'; this.#fit('trigger', hand, trigger); this.#status('Aim at dot and pull'); } }
  aligned(hand, q) { if (this.#on('aim') || this.#on('fit')) { this.step = 'fit'; this.#fit('align', hand, q); this.#status('Check the fit'); } }
  /** Slide the gun in your hand. axis: 0 right, 1 up, 2 back. */
  nudge(hand, axis, by) {
    const o = [...(this.settings.offset[hand] ?? [0, 0, 0])], most = CONFIG.input.offsetMax;
    o[axis] = Math.min(most, Math.max(-most, o[axis] + by)); this.#fit('offset', hand, o);
  }
  /** Fire later or sooner in the pull. */
  weight(hand, by) {
    const t = this.settings.trigger[hand] ?? FACTORY, [low, high] = CONFIG.input.trigger.range;
    this.#fit('trigger', hand, { ...t, at: Math.min(high, Math.max(low, t.at + by)) });
  }
  forgetFit(hand) { for (const kind of ['align', 'offset', 'trigger']) delete this.settings[kind][hand]; this.emit('settings', this.settings); this.align(); }
  #on(step) { return this.mode === 'aligning' && this.step === step; }
  #fit(kind, hand, value) { this.settings[kind][hand] = value; this.emit('settings', this.settings); }
  start() {
    if (!this.timed) return;
    this.mode = 'playing'; this.#fresh(); this.run = new Run(this.drill, this.random);
    this.emit('reloaded'); this.emit('home'); this.#status('Lower the gun');
  }
  /** Safe to call at any time, in any mode. */
  stop(note = this.timed ? 'Press Start' : 'Range is hot') {
    if (this.mode === 'idle') return;
    if (this.mode === 'aligning') this.emit('settings', this.settings); // keeps any thumbstick changes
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

  /** Once a frame. ray: the gun's { origin, dir }, or null. feet: where the player is. auto: no headset, so nothing to lower. */
  update(now, { ray, feet = { x: 0, z: 0 }, lowered, tracked = true, auto = false }) {
    if (tracked) this.lostAt = null;
    else if (this.busy && now - (this.lostAt ??= now) > CONFIG.run.trackingGrace) return this.stop('Lost the controller');
    if (ray) this.trace.add(now, ray.dir);
    if (this.mode === 'playing') this.#advance(now, lowered || auto, auto, feet);
    if (this.reloadAt && now >= this.reloadAt) { this.reloadAt = null; this.rounds = CONFIG.gun.magazine; this.emit('reloaded'); this.emit('change'); }
    if (this.wanted !== null) this.#tryFire(now, ray, auto, feet);
    if (this.settleAt !== null && now > this.settleAt + CONFIG.trace.after) {
      const path = this.trace.around(this.settleAt);
      this.lastShot = { path, pull: pullMovement(path), dist: this.shotDist }; this.settleAt = null; this.emit('change');
    }
  }
  #advance(now, lowered, auto, feet) {
    if (this.run.over) { if (lowered && now > this.restAt) this.start(); return; }
    if (this.drill.stage && this.run.state === 'ready') {
      const inBox = Math.hypot(feet.x, feet.z) < CONFIG.run.startRadius, note = inBox ? 'Lower the gun' : 'Go to the start box';
      if (note !== this.note) this.#status(note);
      lowered &&= inBox;
    }
    const state = this.run.update(now, lowered);
    if (state === 'standby') { this.emit('clear'); this.#status('Stand by'); }
    if (state === 'live') this.#status('Go');
    if (this.run.over) this.#finish(now, auto);
  }
  #outside(feet) {
    const { area } = this.drill, k = CONFIG.run.faultLeeway;
    return !!area && (feet.x < area.x[0] - k || feet.x > area.x[1] + k || feet.z < area.z[0] - k || feet.z > area.z[1] + k);
  }
  #tryFire(now, ray, auto, feet) {
    if (now < this.readyAt || this.reloadAt) { if (now - this.wanted > CONFIG.input.buffer) this.wanted = null; return; }
    this.wanted = null;
    if (!ray) return;
    if (!this.rounds) return this.emit('empty');
    this.rounds--; this.readyAt = now + CONFIG.gun.cycle;
    const live = this.run?.state === 'live', fault = live && this.#outside(feet);
    const shot = resolveShot(ray, { targets: this.targets, walls: this.drill.walls, backstop: CONFIG.venues[this.settings.venue].backstop, down: this.run?.down, now }), { hit } = shot;
    this.shotDist = shot.dist;
    this.emit('shot', { ...shot, last: !this.rounds, live, fault });
    if (!this.timed) this.practice.push({ hit });
    if (live || !this.timed) this.settleAt = now;
    if (this.run && !this.run.over) { this.run.shot(now, hit, fault); if (this.run.over) return this.#finish(now, auto); }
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
