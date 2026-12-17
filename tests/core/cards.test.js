// Seam 2: songs + game code + round -> rounds, cards, play order
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitRounds, makeCards, makeCard, playOrder, CENTER } from '../../src/core.js';

const range = n => [...Array(n)].map((_, i) => i);
const sorted = a => [...a].sort((x, y) => x - y);

test('a playlist is split into rounds that use every song exactly once', () => {
  const rounds = splitRounds(160, 'party', 3);
  assert.equal(rounds.length, 3);
  assert.deepEqual(sorted(rounds.flat()), range(160));
});

test('round sizes differ by at most one song', () => {
  assert.deepEqual(splitRounds(10, 'x', 3).map(r => r.length), [4, 3, 3]);
  assert.deepEqual(splitRounds(150, 'x', 3).map(r => r.length), [50, 50, 50]);
  assert.deepEqual(splitRounds(151, 'x', 2).map(r => r.length), [76, 75]);
});

test('the split is random but the same for the same game code', () => {
  assert.deepEqual(splitRounds(60, 'code-a', 3), splitRounds(60, 'code-a', 3));
  assert.notDeepEqual(splitRounds(60, 'code-a', 3), splitRounds(60, 'code-b', 3));
  assert.notDeepEqual(splitRounds(60, 'code-a', 3)[0], range(20), 'not just list order');
});

test('a card has 24 different songs from its round and an empty centre', () => {
  const pool = range(60).map(i => i + 100);
  const card = makeCard(pool, 'party', 1, 1);
  assert.equal(card.length, 25);
  assert.equal(CENTER, 12);
  assert.equal(card[12], null);
  const songs = card.filter(c => c !== null);
  assert.equal(songs.length, 24);
  assert.equal(new Set(songs).size, 24);
  for (const s of songs) assert.ok(pool.includes(s), `${s} is from the pool`);
});

test('every card in a set is different', () => {
  const cards = makeCards(range(50), 'party', 1, 25);
  assert.equal(cards.length, 25);
  assert.equal(new Set(cards.map(c => c.join(','))).size, 25);
});

test('cards are unique even when the pool is exactly 24 songs', () => {
  const cards = makeCards(range(24), 'tight', 1, 40);
  assert.equal(new Set(cards.map(c => c.join(','))).size, 40);
});

test('the same inputs always give the same cards', () => {
  assert.deepEqual(makeCards(range(50), 'party', 2, 25), makeCards(range(50), 'party', 2, 25));
});

test('a card does not change when more cards are printed later', () => {
  const few = makeCards(range(50), 'party', 1, 22);
  const more = makeCards(range(50), 'party', 1, 30);
  assert.deepEqual(more.slice(0, 22), few);
  assert.deepEqual(makeCard(range(50), 'party', 1, 7), few[6]);
});

test('rounds and game codes give different cards', () => {
  const pool = range(50);
  assert.notDeepEqual(makeCard(pool, 'party', 1, 1), makeCard(pool, 'party', 2, 1));
  assert.notDeepEqual(makeCard(pool, 'party', 1, 1), makeCard(pool, 'other', 1, 1));
});

test('too few songs for a card is an error that says how many are needed', () => {
  assert.throws(() => makeCards(range(23), 'party', 1, 5), /24 songs.*23/);
});

test('printed cards stay identical across versions of this tool', () => {
  // Known-good card recorded when the cards were first generated. If this fails,
  // a code change would make already-printed cards disagree with the host screen.
  assert.deepEqual(makeCard(range(50), 'disco-42', 1, 1), CARD_1);
});

test('play order uses every song of the round once, and is stable', () => {
  const pool = range(50).map(i => i * 2);
  const order = playOrder(pool, 'party', 1);
  assert.deepEqual(sorted(order), sorted(pool));
  assert.deepEqual(order, playOrder(pool, 'party', 1));
  assert.notDeepEqual(order, pool);
  assert.notDeepEqual(order, playOrder(pool, 'party', 2));
});

const CARD_1 = [47, 31, 2, 15, 28, 32, 35, 25, 16, 44, 23, 39, null, 19, 38, 36, 42, 26, 11, 20, 5, 30, 8, 48, 9];
