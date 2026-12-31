// Chooses how much detail this device can draw, and backs off if it struggles.
import { CONFIG } from './config.js';

/** The quality tier for a browser's user agent and graphics chip name. Anything unrecognised on a headset gets the safe choice. */
export function pickTier(agent = '', gpu = '') {
  if (/Quest 3/i.test(agent)) return 'high';                                 // Quest 3 and 3S
  if (/Quest|OculusBrowser/i.test(agent)) return /Quest/i.test(agent) || !/Adreno.*\b[78]\d\d\b/i.test(gpu) ? 'low' : 'high';
  return /Android|iPhone|iPad|Mobile/i.test(agent) ? 'low' : 'ultra';
}
export function gpuName(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
}

/** Watches frame times. `frame` returns true when quality should drop one step. It never raises it, so detail doesn't flicker. */
export class Governor {
  step = 0; #frames = 0; #late = 0; #strikes = 0;
  reset() { this.step = this.#frames = this.#late = this.#strikes = 0; }
  frame(ms, hz) {
    const G = CONFIG.governor;
    if (ms > G.ignore || this.step >= G.steps) return false; // a pause, not slowness
    this.#frames++; if (ms > (G.late * 1000) / hz) this.#late++;
    if (this.#frames < G.window) return false;
    this.#strikes = this.#late / this.#frames > G.allowed ? this.#strikes + 1 : 0; this.#frames = this.#late = 0;
    if (this.#strikes < G.strikes) return false;
    this.#strikes = 0; this.step++;
    return true;
  }
}
/** The settings that can change while playing, after `step` drops. */
export function live(tier, step) {
  const G = CONFIG.governor;
  return { foveation: Math.min(1, tier.foveation + G.foveation * step), scenery: tier.scenery * (step >= 2 ? G.scenery : 1), hz: step >= G.steps ? Math.min(G.hz, tier.maxHz) : tier.maxHz };
}
