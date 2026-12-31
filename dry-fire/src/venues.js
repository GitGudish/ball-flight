// Swaps between ranges. Each is built the first time it is needed, then kept.
import { buildIndoor } from './indoor.js';
import { LOOKS } from './looks.js';
import { buildOutdoor } from './outdoor.js';

export class Venues {
  #built = {}; #share = 1; current = null;
  constructor(scene, renderer, tier) { Object.assign(this, { scene, renderer, tier }); }
  show(id, stage) {
    const v = (this.#built[id] ??= id === 'indoor' ? buildIndoor(this.renderer, this.tier) : buildOutdoor(this.renderer, this.tier, LOOKS[id])), { scene } = this;
    if (v !== this.current) {
      this.current?.group.removeFromParent(); this.current = v; scene.add(v.group);
      scene.background = v.background; scene.fog = v.fog; scene.environment = v.environment;
    }
    v.setScenery(this.#share); v.refresh(stage);
  }
  update(now, eye) { this.current?.update?.(now, eye); }
  setScenery(share) { this.#share = share; this.current?.setScenery(share); }
}
