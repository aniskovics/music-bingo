// How long a round lasts, so the host can choose the number of rounds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateRound } from '../../src/core.js';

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
