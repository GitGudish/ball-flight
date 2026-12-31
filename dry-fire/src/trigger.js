// Learns how one trigger moves. A handset may press the controller's trigger only part of the way, or never let it go fully.
import { CONFIG } from './config.js';

const T = CONFIG.input.trigger;
export const FACTORY = { rest: 0, peak: 1, at: T.at };
/** at: how far through the travel it fires. rest and peak: what the trigger reads when let go and when fully pulled. */
export const levels = ({ rest, peak, at }) => ({ fire: rest + (peak - rest) * at, reset: rest + (peak - rest) * at * T.release });
export const validTrigger = (t) => !!t && [t.rest, t.peak, t.at].every(Number.isFinite) && t.rest >= 0 && t.peak <= 1 && t.peak - t.rest >= T.travel && t.at >= T.range[0] && t.at <= T.range[1];

const middle = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];

export class TriggerLearner {
  #low = 1; #high = 0; #rests = []; #peaks = []; #pulling = false;
  get pulls() { return this.#peaks.length; }
  /** Feed it every frame. Returns true when a pull has just been completed. */
  push(v) {
    if (!this.#pulling) {
      this.#low = Math.min(this.#low, v);
      if (v - this.#low >= T.travel) { this.#pulling = true; this.#high = v; }
      return false;
    }
    this.#high = Math.max(this.#high, v);
    if (v > (this.#low + this.#high) / 2) return false;
    this.#rests.push(this.#low); this.#peaks.push(this.#high); this.#pulling = false; this.#low = v; return true;
  }
  /** The middle of each, so one lazy pull or false reading does not decide it. */
  get result() { return this.pulls < T.pulls ? null : { rest: middle(this.#rests), peak: middle(this.#peaks), at: T.at }; }
}
