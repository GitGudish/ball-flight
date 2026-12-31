// Swaps between ranges. Each is built the first time it is needed, then kept.
import { buildIndoor } from './indoor.js';
import { buildOutdoor } from './outdoor.js';

const BUILD = { indoor: buildIndoor, outdoor: buildOutdoor };

export class Venues {
  #built = {}; #share = 1; current = null;
  constructor(scene, renderer, tier) { Object.assign(this, { scene, renderer, tier }); }
  show(id, stage) {
    const v = (this.#built[id] ??= BUILD[id](this.renderer, this.tier)), { scene } = this;
    if (v !== this.current) {
      this.current?.group.removeFromParent(); this.current = v; scene.add(v.group);
      scene.background = v.background; scene.fog = v.fog; scene.environment = v.environment;
    }
    v.setScenery(this.#share); v.refresh(stage);
  }
  setScenery(share) { this.#share = share; this.current?.setScenery(share); }
}
