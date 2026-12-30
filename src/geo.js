import { RAD } from './physics.js';
const M = 6371008.8 * RAD; // metres per degree of latitude

export function distance(a, b) {
  return Math.hypot((b.lat - a.lat) * M, (b.lng - a.lng) * M * Math.cos(((a.lat + b.lat) / 2) * RAD));
}
export function bearing(a, b) {
  return Math.atan2((b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * RAD), b.lat - a.lat);
}
// Point x metres right and y metres along the bearing (radians) from origin.
export function offset(o, brg, x, y) {
  const n = y * Math.cos(brg) - x * Math.sin(brg), e = y * Math.sin(brg) + x * Math.cos(brg);
  return { lat: o.lat + n / M, lng: o.lng + e / (M * Math.cos(o.lat * RAD)) };
}
export function toLocal(o, brg, p) {
  const n = (p.lat - o.lat) * M, e = (p.lng - o.lng) * M * Math.cos(o.lat * RAD);
  return { x: e * Math.cos(brg) - n * Math.sin(brg), y: n * Math.cos(brg) + e * Math.sin(brg) };
}
