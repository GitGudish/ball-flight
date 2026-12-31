// Where the player stands. Real steps always count. The thumbstick (or WASD) adds to them, so stages work in a small room.
import { CONFIG } from './config.js';
const M = CONFIG.move;

/** Keeps a move inside the area. Someone who has really walked outside it can still move back in. */
export const limit = (from, step, [lo, hi]) => Math.min(Math.max(from + step, Math.min(lo, from)), Math.max(hi, from)) - from;

/** True if standing at (x, z) would put you in a wall. */
export const blocked = (walls, x, z) => walls.some((w) => {
  const a = ((w.turn ?? 0) * Math.PI) / 180, dx = x - w.x, dz = z - w.z, c = Math.cos(a), s = Math.sin(a);
  return Math.abs(dx * s + dz * c) < M.girth && Math.abs(dx * c - dz * s) < w.w / 2 + M.girth;
});

export class Player {
  x = 0; z = 0; crouch = 0; #vx = 0; #vz = 0;
  /** Undo thumbstick movement, which returns anyone who has not walked to the start. */
  home() { this.x = this.z = this.#vx = this.#vz = 0; }
  /** stick is {x, y} with forward negative, yaw is where the head faces, head is its place in the range. Returns true if it moved. */
  update(dt, stick, yaw, head, area, walls = []) {
    const size = Math.min(1, Math.hypot(stick.x, stick.y)), on = area && size > M.deadzone, k = 1 - Math.exp(-M.ramp * dt);
    const c = Math.cos(yaw), s = Math.sin(yaw), wx = on ? stick.x * c + stick.y * s : 0, wz = on ? stick.y * c - stick.x * s : 0;
    this.#vx += (wx * M.speed - this.#vx) * k; this.#vz += (wz * M.speed - this.#vz) * k;
    if (!area || Math.hypot(this.#vx, this.#vz) < 0.01) { this.#vx = this.#vz = 0; return false; }
    let dx = limit(head.x, this.#vx * dt, area.x), dz = limit(head.z, this.#vz * dt, area.z);
    if (!blocked(walls, head.x, head.z)) { // slide along walls. Anyone who really walked into one can always get out
      if (blocked(walls, head.x + dx, head.z)) dx = 0;
      if (blocked(walls, head.x + dx, head.z + dz)) dz = 0;
    }
    this.x += dx; this.z += dz;
    return true;
  }
}
