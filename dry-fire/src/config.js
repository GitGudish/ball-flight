// Every tuning number in the game. Distances are metres, times are milliseconds, angles are radians, unless a name says otherwise.
import { STAGES } from './stages.js';
export const YARD = 0.9144;

const paper = (x) => ({ kind: 'paper', x, y: 1.35 });
const plate = (x) => ({ kind: 'plate', x, y: 1.25 });

export const CONFIG = {
  // `each` is the shots needed per paper target. A drill ends after that many shots, or with `free`, once every target has its hits.
  drills: [
    { id: 'practice', name: 'Free practice', tag: 'No timer', targets: [paper(0)] },
    { id: 'draw', name: 'Draw', tag: '1 shot', targets: [paper(0)], each: 1 },
    { id: 'bill', name: 'Bill Drill', tag: '6 shots', targets: [paper(0)], each: 6 },
    { id: 'transitions', name: 'Transitions', tag: '3 targets, 2 each', targets: [paper(-0.9), paper(0), paper(0.9)], each: 2 },
    { id: 'plates', name: 'Plate rack', tag: '6 plates', targets: [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75].map(plate), free: true },
    ...STAGES,
  ],
  yards: [3, 5, 7, 10, 15, 25],
  venues: {
    indoor: { name: 'Indoor', backstop: 28.5, echo: 0.35 }, outdoor: { name: 'Sand', backstop: 26, echo: 0.08, outdoors: true }, grass: { name: 'Grass', backstop: 26, echo: 0.08, outdoors: true },
    rain: { name: 'Rain', backstop: 26, echo: 0.05, outdoors: true }, snow: { name: 'Snow', backstop: 26, echo: 0.02, outdoors: true },
  },
  defaults: { drill: 'practice', yards: 7, sight: 'irons', venue: 'indoor', quality: 'auto' },
  score: { miss: -10, plate: 5, bulletRadius: 0.0045 },
  paper: {
    w: 0.45, h: 0.75,
    zones: [ // best first
      { points: 5, w: 0.15, h: 0.28, y: 0 }, { points: 5, w: 0.10, h: 0.08, y: 0.27 },
      { points: 3, w: 0.30, h: 0.46, y: 0 }, { points: 1, w: 0.45, h: 0.75, y: 0 },
    ],
  },
  octagon: { w: 0.45, h: 0.57, zones: [{ points: 5, w: 0.15, h: 0.24, y: 0 }, { points: 3, w: 0.30, h: 0.40, y: 0 }, { points: 1, w: 0.45, h: 0.57, y: 0 }] },
  plate: { radius: 0.1 },
  popper: { neck: 0.13, foot: 0.66 }, // body width, and how far the hinge is below the middle of the head
  run: { settle: 700, delayMin: 1200, delayRandom: 2500, limit: 30000, stageLimit: 90000, startRadius: 0.75, faultLeeway: 0.3, rest: 1500, trackingGrace: 400 },
  gun: { magazine: 15, cycle: 70, reload: 650, zero: 15 * YARD },
  input: {
    // at: fires this far through the pull. release: lets go at this share of that. travel: the least movement that counts as a pull
    trigger: { at: 0.55, release: 0.64, travel: 0.15, pulls: 3, range: [0.3, 0.85], step: 0.05 },
    tap: 80, // a pull shorter than this can be over before the game sees it, so trust the browser that it happened
    squeezeOn: 0.7, squeezeOff: 0.5, setupHold: 2000, buffer: 160,
    offsetStep: 0.01, offsetMax: 0.2, // moving the gun to match your hand
    smoothing: { minHz: 14, hzPerRadian: 40 }, // steadies tremor when still, gets out of the way when moving
    stickDeadzone: 0.2, tuneSpeed: 0.08,
    holsterDrop: 0.4, holsterTilt: -0.5, // gun this far below the eyes, pointing at least this far down
  },
  move: { girth: 0.25, speed: 1.9, ramp: 14, deadzone: 0.2, eye: 1.65, crouch: 1.0, crouchSpeed: 10, boardReach: 1.2 },
  trace: { before: 400, after: 150, pull: 100, view: 0.012 },
  haptics: { shot: [0.9, 60], empty: [0.25, 20], reload: [0.45, 40], ui: [0.2, 12] }, // strength, length
  feel: {
    slideTravel: 0.036, kick: 0.05, push: 0.012, kickDecay: 22, flash: 38, triggerTravel: 0.006,
    paperKick: 2.6, paperSpring: 130, paperDamping: 5, plateFall: 13,
    brass: { count: 10, life: 1400, speed: [1.5, 1.7, 0.35], gravity: 9.8, bounce: 0.35 },
    debris: { paper: 5, noshoot: 5, plate: 12, wall: 6, ground: 9, count: 40, life: 420, speed: 1.6 },
    smoke: { count: 5, life: 650, size: 0.09, opacity: 0.16 },
  },
  render: { prepareGap: 250, exposure: 1.15, fov: 98 },
  // Picked from the headset. texture and scenery are fractions of full detail. shadow is the shadow map's width.
  // scale is resolution against the headset's own default. panels is the sharpness of the menus. simple: one shadow lookup a pixel and plainer materials.
  quality: {
    low: { name: 'Quest 2', scale: 1.0, foveation: 0.6, maxHz: 72, pixelRatio: 1, texture: 0.5, anisotropy: 4, scenery: 0.35, shadow: 1024, terrain: 70, reflections: false, panels: 0.75, simple: true },
    mid: { name: 'Quest 3S', scale: 1.1, foveation: 0.3, maxHz: 90, pixelRatio: 1.5, texture: 1, anisotropy: 8, scenery: 0.7, shadow: 2048, terrain: 90, reflections: true, panels: 0.75, simple: true },
    high: { name: 'Quest 3', scale: 1.2, foveation: 0.3, maxHz: 90, pixelRatio: 1.5, texture: 1, anisotropy: 8, scenery: 0.8, shadow: 2048, terrain: 110, reflections: true, panels: 1, simple: true },
    ultra: { name: 'Computer', scale: 1.4, foveation: 0, maxHz: 120, pixelRatio: 2, texture: 1, anisotropy: 16, scenery: 1, shadow: 2048, terrain: 140, reflections: true, panels: 1, simple: false },
  },
  // When frames run late, quality drops one step at a time.
  governor: { window: 120, late: 1.35, allowed: 0.12, strikes: 2, ignore: 250, steps: 3, foveation: 0.3, scenery: 0.4, hz: 72, scale: 0.1 }, // scale: resolution lost for each step, from the next time you enter VR
  range: { width: 7, height: 3.2, length: 32, behind: 3, ambient: 0.3, fill: 1.5, lamps: { first: -1, gap: 4, count: 7, width: 2.4 } },
  audio: { volume: 0.8, shot: 0.55, speedOfSound: 343 },
  theme: {
    bg: '#12161b', card: '#1c2229', line: '#313a45', text: '#f3f5f7', dim: '#9aa6b2',
    accent: '#f0b43c', onAccent: '#1a1406', good: '#7bd88f', bad: '#ff7d66', cool: '#6fb6ff',
  },
};
