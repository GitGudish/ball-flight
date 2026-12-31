// Every tuning number in the game. Distances are metres, times are milliseconds, angles are radians, unless a name says otherwise.
export const YARD = 0.9144;

const paper = (x) => ({ kind: 'paper', x, y: 1.35 });
const plate = (x) => ({ kind: 'plate', x, y: 1.25 });

export const CONFIG = {
  drills: [ // `each` is the shots needed per target. Without it, the drill ends when every target is down.
    { id: 'practice', name: 'Free practice', tag: 'No timer', targets: [paper(0)] },
    { id: 'draw', name: 'Draw', tag: '1 shot', targets: [paper(0)], each: 1 },
    { id: 'bill', name: 'Bill Drill', tag: '6 shots', targets: [paper(0)], each: 6 },
    { id: 'transitions', name: 'Transitions', tag: '3 targets, 2 each', targets: [paper(-0.9), paper(0), paper(0.9)], each: 2 },
    { id: 'plates', name: 'Plate rack', tag: '6 plates', targets: [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75].map(plate) },
  ],
  yards: [3, 5, 7, 10, 15, 25],
  defaults: { drill: 'practice', yards: 7, sight: 'irons' },
  score: { miss: -10, plate: 5, bulletRadius: 0.0045 },
  paper: {
    w: 0.45, h: 0.75,
    zones: [ // best first
      { points: 5, w: 0.15, h: 0.28, y: 0 }, { points: 5, w: 0.10, h: 0.08, y: 0.27 },
      { points: 3, w: 0.30, h: 0.46, y: 0 }, { points: 1, w: 0.45, h: 0.75, y: 0 },
    ],
  },
  plate: { radius: 0.1 },
  run: { settle: 700, delayMin: 1200, delayRandom: 2500, limit: 30000, rest: 1500, trackingGrace: 400 },
  gun: { magazine: 15, cycle: 70, reload: 450, zero: 15 * YARD },
  input: {
    fire: 0.55, reset: 0.35, squeezeOn: 0.7, squeezeOff: 0.5, buffer: 160,
    smoothing: { minHz: 14, hzPerRadian: 40 }, // steadies tremor when still, gets out of the way when moving
    stickDeadzone: 0.2, tuneSpeed: 0.08,
    holsterDrop: 0.4, holsterTilt: -0.5, // gun this far below the eyes, pointing at least this far down
  },
  trace: { before: 400, after: 150, pull: 100, view: 0.012 },
  haptics: { shot: [0.9, 60], empty: [0.25, 20], reload: [0.45, 40], ui: [0.2, 12] }, // strength, length
  feel: {
    slideTravel: 0.036, kick: 0.028, kickDecay: 24, flash: 38, triggerTravel: 0.006,
    paperKick: 2.6, paperSpring: 130, paperDamping: 5, plateFall: 13,
    brass: { count: 10, life: 1400, speed: [1.5, 1.7, 0.35], gravity: 9.8, bounce: 0.35 },
    debris: { paper: 5, plate: 12, count: 40, life: 420, speed: 1.6 },
    smoke: { count: 5, life: 650, size: 0.09, opacity: 0.16 },
  },
  render: { scale: 1.2, foveation: 0.3, maxHz: 90, exposure: 1.15, maxPixelRatio: 2, fov: 98 },
  range: { width: 7, height: 3.2, length: 32, behind: 3, ambient: 0.3, fill: 1.5, lamps: { first: -1, gap: 4, count: 7, width: 2.4 } },
  audio: { volume: 0.8, shot: 0.55, room: 0.35, speedOfSound: 343 },
  theme: {
    bg: '#12161b', card: '#1c2229', hover: '#2a323c', line: '#313a45', text: '#f3f5f7', dim: '#9aa6b2',
    accent: '#f0b43c', onAccent: '#1a1406', good: '#7bd88f', bad: '#ff7d66', cool: '#6fb6ff',
  },
};
