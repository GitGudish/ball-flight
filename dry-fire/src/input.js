// Turns a VR controller, or a mouse, into one steady gun pose plus events:
//   trigger   reload   setup (reload held down)   swap (now using the other hand)   pull {n} and learned {trigger}, after learn()
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { CONFIG } from './config.js';
import { Emitter } from './events.js';
import { FACTORY, TriggerLearner, levels } from './trigger.js';

const C = CONFIG.input, UP = new Vector3(0, 1, 0), ZERO = new Vector3();

export class Input extends Emitter {
  position = new Vector3(); quaternion = new Quaternion(); pull = 0; tracked = false; hand = 'right'; stick = { x: 0, y: 0 }; crouch = false;
  #rawP = new Vector3(); #rawQ = new Quaternion(); #lastQ = new Quaternion(); #q = new Quaternion(); #m = new Matrix4(); #v = new Vector3(); #e = new Euler();
  #held = false; #squeezed = false; #squeezedFor = 0; #learner = null; #taps = 0; #mouse = { x: 0, y: 0, down: false }; #keys = new Set();

  constructor(xr, camera, canvas, settings) {
    super();
    Object.assign(this, { xr, camera, settings });
    this.hands = [0, 1].map((i) => {
      const h = { ray: xr.getController(i), grip: xr.getControllerGrip(i), source: null, polled: false, since: 0 };
      h.ray.addEventListener('connected', (e) => { h.source = e.data; });
      h.ray.addEventListener('disconnected', () => { h.source = null; });
      // A quick tap can begin and end between two frames. The browser still reports it, so count it here.
      h.ray.addEventListener('selectstart', () => { h.polled = false; h.since = performance.now(); });
      h.ray.addEventListener('selectend', () => { if (!h.polled && performance.now() - h.since < C.tap && h.source?.handedness === this.hand) this.#taps++; });
      return h;
    });
    const point = (e) => { this.#mouse.x = (e.clientX / innerWidth) * 2 - 1; this.#mouse.y = 1 - (e.clientY / innerHeight) * 2; };
    addEventListener('pointermove', point);
    canvas.addEventListener('pointerdown', (e) => { point(e); this.#mouse.down = true; this.#taps++; });
    for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => { this.#mouse.down = false; });
    addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey) return; this.#keys.add(e.code); if (e.code === 'KeyR' && !e.repeat) this.emit('reload'); });
    addEventListener('keyup', (e) => this.#keys.delete(e.code)); addEventListener('blur', () => this.#keys.clear());
  }
  get #active() { return this.hands.find((h) => h.source?.gamepad && h.source.handedness === this.hand); }
  /** Watch the next few pulls to find out how this trigger moves. Nothing fires meanwhile. */
  learn() { this.#learner = new TriggerLearner(); }
  #levels(hand) { return levels(this.settings.trigger[hand] ?? FACTORY); }
  /** Forget held buttons and motion, for example when VR starts or ends. */
  reset() { this.#held = this.#squeezed = this.#mouse.down = this.tracked = false; this.#taps = this.#squeezedFor = 0; this.#learner = null; this.#keys.clear(); }
  /** The player moved without moving their hands, so carry the gun along instead of letting it lag. */
  shift(x, z) { this.position.x += x; this.position.z += z; }
  pulse([strength, ms]) { this.#active?.source.gamepad.hapticActuators?.[0]?.pulse(strength, ms)?.catch?.(() => {}); }

  update(dt, { sightHeight, canSwap, tuning }) {
    const was = this.tracked; this.stick.x = this.stick.y = 0;
    if (this.xr.isPresenting) this.#readController(dt, canSwap, tuning); else this.#readMouse(sightHeight);
    if (this.tracked) this.#smooth(dt, !was);
    while (this.#taps > 0) { this.#taps--; if (this.tracked) this.emit('trigger'); }
  }
  #readController(dt, canSwap, tuning) {
    if (canSwap) for (const h of this.hands) {
      if (h.source?.gamepad && h.source.handedness !== this.hand && h.source.gamepad.buttons[0]?.value > this.#levels(h.source.handedness).fire) { this.hand = h.source.handedness; this.#held = true; h.polled = true; this.tracked = false; this.emit('swap'); break; }
    }
    for (const { source } of this.hands) if (source?.gamepad) { // either thumbstick will do
      const [x = 0, y = 0] = [source.gamepad.axes[2], source.gamepad.axes[3]];
      if (Math.hypot(x, y) > Math.hypot(this.stick.x, this.stick.y)) { this.stick.x = x; this.stick.y = y; }
    }
    if (tuning) { if (tuning === 'fit') this.#tune(dt, this.stick.x, this.stick.y); this.stick.x = this.stick.y = 0; }
    const h = this.#active;
    this.tracked = !!h?.ray.visible;
    if (!this.tracked) { this.pull = 0; return; }
    const { buttons } = h.source.gamepad;
    this.#rawP.copy(h.grip.position); this.#rawQ.copy(h.ray.quaternion);
    const { align, offset } = this.settings;
    if (align[this.hand]) this.#rawQ.multiply(this.#q.fromArray(align[this.hand]));
    if (offset[this.hand]) this.#rawP.add(this.#v.fromArray(offset[this.hand]).applyQuaternion(this.#rawQ));

    this.pull = buttons[0]?.value ?? 0;
    if (this.#learner) this.#study(h); else {
      const { fire, reset } = this.#levels(this.hand), held = this.pull > (this.#held ? reset : fire);
      if (held) h.polled = true;
      if (held && !this.#held) this.#taps++;
      this.#held = held;
    }
    const squeeze = buttons[1]?.value ?? 0, squeezed = squeeze > (this.#squeezed ? C.squeezeOff : C.squeezeOn);
    if (squeezed && !this.#squeezed) this.emit('reload');
    const before = this.#squeezedFor; this.#squeezed = squeezed; this.#squeezedFor = squeezed ? before + dt * 1000 : 0;
    if (before < C.setupHold && this.#squeezedFor >= C.setupHold) this.emit('setup');
  }
  #study(h) {
    const l = this.#learner; h.polled = true; this.#taps = 0;
    if (!l.push(this.pull)) return;
    if (l.result) { this.#learner = null; this.#held = true; this.emit('learned', { trigger: l.result }); } else this.emit('pull', { n: l.pulls }); // held: it must reset before it can fire
  }
  #tune(dt, x, y) {
    if (Math.hypot(x, y) < C.stickDeadzone) return;
    const { align } = this.settings, q = new Quaternion().fromArray(align[this.hand] ?? [0, 0, 0, 1]);
    align[this.hand] = q.multiply(this.#q.setFromEuler(this.#e.set(-y * dt * C.tuneSpeed, -x * dt * C.tuneSpeed, 0))).normalize().toArray();
  }
  /** On a normal screen, hold the gun in front of the eye with its sights on the pointer. */
  #readMouse(sightHeight) {
    const key = (...k) => (k.some((c) => this.#keys.has(c)) ? 1 : 0);
    this.stick.x = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft'); this.stick.y = key('KeyS', 'ArrowDown') - key('KeyW', 'ArrowUp'); this.crouch = !!key('KeyC');
    this.tracked = true; this.pull = this.#mouse.down ? 1 : 0;
    const eye = this.camera.position, dir = this.#v.set(this.#mouse.x, this.#mouse.y, 0.5).unproject(this.camera).sub(eye).normalize();
    this.#rawQ.setFromRotationMatrix(this.#m.lookAt(ZERO, dir, UP));
    this.#rawP.copy(eye).addScaledVector(dir, 0.6).sub(this.#v.set(0, sightHeight, 0).applyQuaternion(this.#rawQ));
  }
  #smooth(dt, snap) {
    const speed = dt > 0 ? this.#rawQ.angleTo(this.#lastQ) / dt : 0;
    const k = snap ? 1 : 1 - Math.exp(-2 * Math.PI * (C.smoothing.minHz + C.smoothing.hzPerRadian * speed) * dt);
    this.quaternion.slerp(this.#rawQ, k); this.position.lerp(this.#rawP, k); this.#lastQ.copy(this.#rawQ);
  }
  /** Line the gun up so that, held exactly as it is now, its sights point at `target`. */
  alignTo(target, sightHeight) {
    const h = this.#active; if (!h || !this.tracked) return null;
    const o = this.settings.offset[this.hand] ?? [0, 0, 0], want = new Quaternion();
    for (let i = 0; i < 3; i++) { // turning the gun also moves its sights, so settle on the answer
      const from = this.#v.set(o[0], o[1] + sightHeight, o[2]).applyQuaternion(want).add(h.grip.position);
      want.setFromRotationMatrix(this.#m.lookAt(from, target, UP));
    }
    return h.ray.quaternion.clone().invert().multiply(want).normalize().toArray();
  }
}
