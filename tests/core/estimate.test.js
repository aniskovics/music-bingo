// How long a round lasts, so the host can choose the number of rounds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateRound, roundsFit } from '../../src/core.js';

test('the same inputs always give the same estimate', () => {
  assert.deepEqual(estimateRound(41, 22, 3), estimateRound(41, 22, 3));
});

test('estimates agree with a large separate simulation (22 players, 3 winners)', () => {
  // From 400 simulated games per size, run separately: 28 -> ~12 songs, 41 -> ~16.5, 83 -> ~32.
  const a = estimateRound(28, 22, 3), b = estimateRound(41, 22, 3), c = estimateRound(83, 22, 3);
  assert.ok(a.songs >= 10 && a.songs <= 14, `28 songs: ${a.songs}`);
  assert.ok(b.songs >= 14 && b.songs <= 19, `41 songs: ${b.songs}`);
  assert.ok(c.songs >= 28 && c.songs <= 36, `83 songs: ${c.songs}`);
  assert.ok(a.crowded > c.crowded, 'small pools end with more winners at once');
});

test('more winners or fewer players make a round longer', () => {
  assert.ok(estimateRound(50, 22, 5).songs > estimateRound(50, 22, 1).songs);
  assert.ok(estimateRound(50, 8, 3).songs > estimateRound(50, 40, 3).songs);
});

test('a round too small for a card has no estimate', () => {
  assert.equal(estimateRound(20, 22, 3), null);
});

/* ---- Planner: how many songs a round needs ---- */
import { songsNeeded, newGame, reduce } from '../../src/core.js';

test('a round of 15 minutes at 45 s per song needs a pool whose round lasts about 20 songs', () => {
  const n = songsNeeded(15, 45, 22, 3);
  assert.ok(n >= 45 && n <= 56, `pool ${n}`);          // 20 songs played ≈ a pool of about 50
  const r = estimateRound(n, 22, 3);
  assert.ok(r.songs >= 20 && r.songs <= 22, `round lasts ${r.songs} songs`);
});

test('longer rounds or shorter clips need more songs', () => {
  assert.ok(songsNeeded(25, 45, 22, 3) > songsNeeded(15, 45, 22, 3));
  assert.ok(songsNeeded(15, 30, 22, 3) > songsNeeded(15, 60, 22, 3));
});

test('very short rounds need at least one card of songs; very long ones are capped', () => {
  assert.equal(songsNeeded(1, 60, 22, 3), 24);
  assert.equal(songsNeeded(600, 5, 22, 3), 300);
});

test('round length is a game setting with a sensible default, and can change after printing', () => {
  const s = newGame({ songsText: [...Array(60)].map((_, i) => `S${i} - A`).join('\n') });
  assert.equal(s.roundMinutes, 15);
  assert.equal(reduce(s, { type: 'setup', patch: { roundMinutes: 999 } }).state.roundMinutes, 120);
  const locked = reduce(s, { type: 'lock' }).state;
  const r = reduce(locked, { type: 'setup', patch: { roundMinutes: 20, clipSeconds: 30 } });
  assert.equal(r.error, undefined);
  assert.deepEqual([r.state.roundMinutes, r.state.clipSeconds], [20, 30]);
});

test('a playlist fits the most rounds that still get 40 songs each, at most 3', () => {
  assert.equal(roundsFit(39), 0);
  assert.equal(roundsFit(40), 1);
  assert.equal(roundsFit(83), 2);
  assert.equal(roundsFit(119), 2);
  assert.equal(roundsFit(120), 3);
  assert.equal(roundsFit(400), 3);
});
