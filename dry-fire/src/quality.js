// Chooses how much detail this device can draw, and backs off if it struggles.
import { CONFIG } from './config.js';

/** The quality tier for a browser's user agent and graphics chip name. Anything unrecognised on a headset gets the safe choice. */
export function pickTier(agent = '', gpu = '') {
  if (/Quest 3S/i.test(agent)) return 'mid';                                 // the Quest 3's chip with a lower-resolution screen
  if (/Quest 3/i.test(agent)) return 'high';
  if (/Quest|OculusBrowser/i.test(agent)) return /Quest/i.test(agent) || !/Adreno.*\b[78]\d\d\b/i.test(gpu) ? 'low' : 'high';
  return /Android|iPhone|iPad|Mobile/i.test(agent) ? 'low' : 'ultra';
}
export function gpuName(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
}

/** Watches frame times. `frame` returns true when quality should drop one step. It never raises it, so detail doesn't flicker. */
export class Governor {
  step = 0; fps = 0; lowest = 0; #time = 0; #frames = 0; #late = 0; #strikes = 0;
  /** Starts measuring again, but remembers what this headset could not manage. */
  reset() { this.fps = this.lowest = this.#time = this.#frames = this.#late = this.#strikes = 0; }
  frame(ms, hz) {
    const G = CONFIG.governor;
    if (ms > G.ignore) return false; // a pause, not slowness
    this.#frames++; this.#time += ms; if (ms > (G.late * 1000) / hz) this.#late++;
    if (this.#frames < G.window) return false;
    this.fps = Math.round((this.#frames * 1000) / this.#time); this.lowest = Math.min(this.lowest || this.fps, this.fps); this.#time = 0;
    this.#strikes = this.#late / this.#frames > G.allowed ? this.#strikes + 1 : 0; this.#frames = this.#late = 0;
    if (this.#strikes < G.strikes || this.step >= G.steps) return false;
    this.#strikes = 0; this.step++;
    return true;
  }
}
/** The settings that can change while playing, after `step` drops. */
export function live(tier, step) {
  const G = CONFIG.governor;
  return { scale: tier.scale * (1 - G.scale * step), foveation: Math.min(1, tier.foveation + G.foveation * step), scenery: tier.scenery * (step >= 2 ? G.scenery : 1), hz: step >= G.steps ? Math.min(G.hz, tier.maxHz) : tier.maxHz };
}
/** Three.js softens shadows with five lookups for every pixel. The graphics chip already blends one lookup well enough. Pass it Three's ShaderChunk before anything is drawn. */
export function simpleShadows(chunks) {
  const from = chunks.shadowmap_pars_fragment, to = from.replace(/vec2 texelSize = vec2\( 1\.0 \) \/ shadowMapSize;\s*vec2 radius[\s\S]*?\* 0\.2;/, 'shadow = texture( shadowMap, shadowCoord.xyz );');
  chunks.shadowmap_pars_fragment = to; return to !== from;
}
