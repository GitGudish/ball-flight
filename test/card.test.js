import test from 'node:test';
import assert from 'node:assert/strict';
import { start, nudgeScore, nudgePutts, toPar, called, totals } from '../src/card.js';

test('score counted from tracked shots follows the putts', () => {
  let e = start(2, 2);
  assert.equal(e.score, 4);
  e = nudgePutts(e, 1, 4); assert.deepEqual([e.score, e.putts], [5, 3]);
  e = nudgeScore(e, 1, 4); assert.deepEqual([e.score, e.putts], [6, 3]); // a penalty
  e = nudgePutts(e, -1, 4); assert.deepEqual([e.score, e.putts], [6, 2]); // now set by hand, so it stays
});
test('entered by hand: starts at par, putts never reach the score', () => {
  let e = nudgeScore(null, 1, 3); assert.deepEqual([e.score, e.putts], [3, null]);
  e = nudgePutts(e, 1, 3); assert.equal(e.putts, 2);
  e = nudgePutts(e, 1, 3); assert.equal(e.putts, 2);
  e = nudgeScore(e, -1, 3); assert.equal(e.score, 3);
  assert.equal(nudgeScore({ score: 1, putts: null, auto: false }, -1, 3).score, 1);
  assert.equal(start(1, 0).score, 1);
});
test('names and totals', () => {
  assert.deepEqual([called(1, 3), called(2, 3), called(3, 3), called(5, 4), called(9, 4), called(5, null)], ['Hole in one', 'Birdie', 'Par', 'Bogey', '+5', '5 strokes']);
  assert.deepEqual([toPar(0), toPar(3), toPar(-2)], ['E', '+3', '−2']);
  const holes = [{ ref: '1', par: 4 }, { ref: '2', par: 3 }, { ref: '3', par: 3 }];
  const t = totals(holes, { 1: { score: 4, putts: 2 }, 2: { score: 5, putts: null } });
  assert.deepEqual([t.holes, t.score, t.over, t.putts, t.putted, t.greens], [2, 9, 2, 2, 1, 1]);
  assert.equal(totals(holes, {}).over, null);
  assert.equal(totals([{ ref: '1', par: null }], { 1: { score: 4, putts: 1 } }).over, null);
});
