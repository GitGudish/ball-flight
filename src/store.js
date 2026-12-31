import { CLUBS } from './physics.js';

const KEY = 'ball-flight-v1';
const defaults = {
  clubs: CLUBS.map((c) => ({ ...c, n: 0 })),
  club: 'Driver', camHeight: 1.5, autoHeight: true, aim: { x: 0.5, y: 0.54 }, box: null, fov: 65, units: 'yd',
  comp: false, leave: 100, shots: [], round: null, rounds: [], pending: null, ball: null, target: null, course: null, range: null, hole: -1, view: null,
};
export const state = structuredClone(defaults);
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* start fresh */ }

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}

// Move the club's usual carry toward a confirmed shot. Mishits and part swings are ignored.
export function learn(club, carryYd) {
  if (Math.abs(carryYd / club.carry - 1) > 0.3) return false;
  club.carry += (carryYd - club.carry) / (Math.min(club.n, 10) + 3);
  club.n++;
  return true;
}
