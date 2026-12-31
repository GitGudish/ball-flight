// Every sound is generated, so there are no audio files to download or license.
import { CONFIG } from './config.js';
const A = CONFIG.audio;
let ctx, out, room, noise, echo = 0;

export function unlock() {
  if (!ctx) {
    ctx = new AudioContext(); out = ctx.createDynamicsCompressor(); // stops overlapping shots from distorting
    const master = ctx.createGain(); master.gain.value = A.volume; out.connect(master).connect(ctx.destination);
    noise = decay(1, 0); const verb = ctx.createConvolver(); verb.buffer = decay(0.9, 5);
    room = ctx.createGain(); room.gain.value = echo; room.connect(verb).connect(out);
  }
  ctx.resume();
}
function decay(seconds, rate) {
  const n = ctx.sampleRate * seconds, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-rate * i) / ctx.sampleRate);
  return b;
}
function play(source, volume, seconds, { delay = 0, echo = false, flat = false } = {}) {
  const g = ctx.createGain(), t = ctx.currentTime + delay;
  g.gain.setValueAtTime(volume, t);
  if (!flat) g.gain.exponentialRampToValueAtTime(0.0005, t + seconds);
  source.connect(g).connect(out); if (echo) g.connect(room);
  source.start(t); source.stop(t + seconds);
}
function tone(freq, volume, seconds, { type = 'sine', drop = 1, ...o } = {}) {
  if (!ctx) return;
  const s = ctx.createOscillator(); s.type = type; s.frequency.value = freq;
  if (drop !== 1) s.frequency.exponentialRampToValueAtTime(freq * drop, ctx.currentTime + seconds);
  play(s, volume, seconds, o);
}
function hiss(rate, volume, seconds, o) { if (!ctx) return; const s = ctx.createBufferSource(); s.buffer = noise; s.playbackRate.value = rate; play(s, volume, seconds, o); }

/** How much the range echoes. */
export const setEcho = (level) => { echo = level; if (room) room.gain.value = level; };
export const shot = () => { hiss(1, A.shot, 0.05, { echo: true }); hiss(0.18, A.shot, 0.2, { echo: true }); tone(150, A.shot, 0.16, { drop: 0.3, echo: true }); };
export const click = (delay = 0) => { hiss(0.9, 0.12, 0.018, { delay }); tone(2100, 0.05, 0.02, { delay, type: 'triangle' }); };
export const reload = (ms) => { click(); hiss(0.4, 0.12, 0.05, { delay: 0.04 }); click(ms / 2000); };
export const slide = () => { hiss(0.5, 0.25, 0.05); click(0.03); };
export const press = () => tone(880, 0.07, 0.05);
export const hover = () => tone(1300, 0.018, 0.025);
export const beep = () => tone(2300, 0.3, 0.3, { type: 'square', flat: true });
export const wrong = () => { tone(220, 0.2, 0.14, { type: 'sawtooth' }); tone(165, 0.2, 0.3, { type: 'sawtooth', delay: 0.15 }); };
export const best = () => [660, 880, 1320].forEach((f, i) => tone(f, 0.12, 0.3, { delay: 0.25 + i * 0.09 }));
export const impact = (kind, dist) => {
  const delay = dist / A.speedOfSound;
  if (kind === 'sky') return;
  if (kind === 'plate') [1900, 3170, 4810].forEach((f, i) => tone(f, 0.16 / (i + 1), 0.7, { delay, echo: true }));
  else hiss(kind === 'ground' ? 0.12 : 0.35, 0.08, kind === 'ground' ? 0.09 : 0.03, { delay });
};
