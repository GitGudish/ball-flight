// Swaps between ranges. Each is built the first time it is needed, then kept.
import { buildIndoor } from './indoor.js';
import { LOOKS } from './looks.js';
import { buildOutdoor } from './outdoor.js';

export class Venues {
  #built = {}; #warmed = new Set(); #share = 1; current = null;
  constructor(scene, renderer, tier) { Object.assign(this, { scene, renderer, tier }); }
  #get(id) { return (this.#built[id] ??= id === 'indoor' ? buildIndoor(this.renderer, this.tier) : buildOutdoor(this.renderer, this.tier, LOOKS[id])); }
  /** Build a range and send its pictures to the graphics chip ahead of time. Returns false if that was already done. */
  prepare(id) {
    if (this.#warmed.has(id)) return false;
    this.#warmed.add(id);
    this.#get(id).group.traverse((o) => { for (const t of [o.material?.map, o.material?.lightMap]) if (t) this.renderer.initTexture(t); });
    return true;
  }
  show(id, stage) {
    const v = this.#get(id), { scene } = this;
    if (v !== this.current) {
      this.current?.group.removeFromParent(); this.current = v; scene.add(v.group);
      scene.background = v.background; scene.fog = v.fog; scene.environment = v.environment;
    }
    v.setScenery(this.#share); v.refresh(stage);
  }
  update(now, eye) { this.current?.update?.(now, eye); }
  setScenery(share) { this.#share = share; this.current?.setScenery(share); }
}
