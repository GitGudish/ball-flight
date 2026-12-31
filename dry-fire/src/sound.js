// All sounds are made here, so there are no audio files to license.
let ctx, noise;
export function unlock() {
  ctx ??= new AudioContext();
  ctx.resume();
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
}
function play(source, volume, length, delay, tail) {
  const g = ctx.createGain(), t = ctx.currentTime + delay;
  g.gain.setValueAtTime(volume, t);
  if (tail) g.gain.exponentialRampToValueAtTime(0.0005, t + length);
  source.connect(g).connect(ctx.destination); source.start(t); source.stop(t + length);
}
function tone(freq, volume, length, delay = 0, type = 'sine', tail = true) {
  if (!ctx) return;
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; play(o, volume, length, delay, tail);
}
function hiss(cutoff, volume, length) {
  if (!ctx) return;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise; f.type = 'lowpass'; f.frequency.value = cutoff; s.connect(f);
  const g = ctx.createGain(), t = ctx.currentTime;
  g.gain.setValueAtTime(volume, t); g.gain.exponentialRampToValueAtTime(0.0005, t + length);
  f.connect(g).connect(ctx.destination); s.start(t); s.stop(t + length);
}
export const shot = () => { hiss(3500, 0.5, 0.22); tone(85, 0.5, 0.12); };
export const click = () => hiss(6000, 0.15, 0.03);
export const beep = () => tone(2300, 0.35, 0.3, 0, 'square', false);
export const wrong = () => tone(180, 0.3, 0.35, 0, 'sawtooth');
export const ding = (metres) => [1900, 3170, 4810].forEach((f, i) => tone(f, 0.16 / (i + 1), 0.7, metres / 343));
