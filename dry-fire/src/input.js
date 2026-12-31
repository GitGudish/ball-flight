// Turns a VR controller, or a mouse, into one steady gun pose plus events: trigger, reload.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { CONFIG } from './config.js';
import { Emitter } from './events.js';

const C = CONFIG.input, UP = new Vector3(0, 1, 0), ZERO = new Vector3();

export class Input extends Emitter {
  position = new Vector3(); quaternion = new Quaternion(); pull = 0; tracked = false; hand = 'right'; stick = { x: 0, y: 0 }; crouch = false;
  #rawP = new Vector3(); #rawQ = new Quaternion(); #lastQ = new Quaternion(); #q = new Quaternion(); #m = new Matrix4(); #v = new Vector3(); #e = new Euler();
  #held = false; #squeezed = false; #taps = 0; #mouse = { x: 0, y: 0, down: false }; #keys = new Set();

  constructor(xr, camera, canvas, align) {
    super();
    Object.assign(this, { xr, camera, align });
    this.hands = [0, 1].map((i) => {
      const h = { ray: xr.getController(i), grip: xr.getControllerGrip(i), source: null, polled: false };
      h.ray.addEventListener('connected', (e) => { h.source = e.data; });
      h.ray.addEventListener('disconnected', () => { h.source = null; });
      // A quick tap can begin and end between two frames. The browser still reports it, so count it here.
      h.ray.addEventListener('selectstart', () => { h.polled = false; });
      h.ray.addEventListener('selectend', () => { if (!h.polled && h.source?.handedness === this.hand) this.#taps++; });
      return h;
    });
    const point = (e) => { this.#mouse.x = (e.clientX / innerWidth) * 2 - 1; this.#mouse.y = 1 - (e.clientY / innerHeight) * 2; };
    addEventListener('pointermove', point);
    canvas.addEventListener('pointerdown', (e) => { point(e); this.#mouse.down = true; this.#taps++; });
    for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => { this.#mouse.down = false; });
    addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey) return; this.#keys.add(e.code); if (e.code === 'KeyR' && !e.repeat) this.emit('reload'); });
    addEventListener('keyup', (e) => this.#keys.delete(e.code)); addEventListener('blur', () => this.#keys.clear());
  }
  /** The support hand is on the gun, or there is no second controller to say otherwise. */
  get gripped() {
    const other = this.hands.find((h) => h.source?.gamepad && h.source.handedness !== this.hand && h.ray.visible);
    return !this.xr.isPresenting || !other || other.grip.position.distanceTo(this.position) < CONFIG.hands.near;
  }
  get #active() { return this.hands.find((h) => h.source?.gamepad && h.source.handedness === this.hand); }
  /** Forget held buttons and motion, for example when VR starts or ends. */
  reset() { this.#held = this.#squeezed = this.#mouse.down = this.tracked = false; this.#taps = 0; this.#keys.clear(); }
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
      if (h.source?.gamepad && h.source.handedness !== this.hand && h.source.gamepad.buttons[0]?.value > C.fire) { this.hand = h.source.handedness; this.#held = true; h.polled = true; this.tracked = false; }
    }
    for (const { source } of this.hands) if (source?.gamepad && !tuning) { // either thumbstick moves you
      const [x = 0, y = 0] = [source.gamepad.axes[2], source.gamepad.axes[3]];
      if (Math.hypot(x, y) > Math.hypot(this.stick.x, this.stick.y)) { this.stick.x = x; this.stick.y = y; }
    }
    const h = this.#active;
    this.tracked = !!h?.ray.visible;
    if (!this.tracked) { this.pull = 0; return; }
    const { buttons, axes } = h.source.gamepad;
    if (tuning) this.#tune(dt, axes[2] ?? 0, axes[3] ?? 0);
    this.#rawP.copy(h.grip.position); this.#rawQ.copy(h.ray.quaternion);
    if (this.align[this.hand]) this.#rawQ.multiply(this.#q.fromArray(this.align[this.hand]));

    this.pull = buttons[0]?.value ?? 0;
    const held = this.pull > (this.#held ? C.reset : C.fire);
    if (held) h.polled = true;
    if (held && !this.#held) this.#taps++;
    this.#held = held;
    const squeeze = buttons[1]?.value ?? 0, squeezed = squeeze > (this.#squeezed ? C.squeezeOff : C.squeezeOn);
    if (squeezed && !this.#squeezed) this.emit('reload');
    this.#squeezed = squeezed;
  }
  #tune(dt, x, y) {
    if (Math.hypot(x, y) < C.stickDeadzone) return;
    const q = new Quaternion().fromArray(this.align[this.hand] ?? [0, 0, 0, 1]);
    this.align[this.hand] = q.multiply(this.#q.setFromEuler(this.#e.set(-y * dt * C.tuneSpeed, -x * dt * C.tuneSpeed, 0))).normalize().toArray();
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
    const from = this.#v.set(0, sightHeight, 0).applyQuaternion(this.quaternion).add(this.position);
    const want = new Quaternion().setFromRotationMatrix(this.#m.lookAt(from, target, UP));
    return h.ray.quaternion.clone().invert().multiply(want).normalize().toArray();
  }
}
