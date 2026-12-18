// Seam 3: card + played songs -> result, and Seam 4: game state and memory
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, reduce, status, cardsFor, derive, serialize, restore, saveTo, loadFrom, lineResult, LINES } from '../../src/core.js';

const SONGS = [...Array(150)].map((_, i) => `Song ${i + 1} - Artist ${i + 1}`).join('\n');
const game = (over = {}) => newGame({ songsText: SONGS, seed: 'party', ...over });
const run = (state, ...actions) => actions.reduce((s, a) => {
  const r = reduce(s, a);
  if (r.error) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}, state);
const playAll = (state, songs) => run(state, ...songs.map(song => ({ type: 'play', song })));

/* ---- Seam 3: lines on a single card ---- */

// A worked example card: cell i holds song 100+i, centre is free.
const CARD = [...Array(25)].map((_, i) => (i === 12 ? null : 100 + i));
const played = (...cells) => new Set(cells.map(i => 100 + i));

test('there are 12 possible lines: 5 rows, 5 columns, 2 diagonals', () => {
  assert.equal(LINES.length, 12);
});

test('a full row is a line', () => {
  assert.deepEqual(lineResult(CARD, played(0, 1, 2, 3, 4)), { lines: 1, full: false });
});

test('a full column is a line', () => {
  assert.deepEqual(lineResult(CARD, played(4, 9, 14, 19, 24)), { lines: 1, full: false });
});

test('both diagonals count, and the free centre helps them', () => {
  assert.deepEqual(lineResult(CARD, played(0, 6, 18, 24)), { lines: 1, full: false });
  assert.deepEqual(lineResult(CARD, played(4, 8, 16, 20)), { lines: 1, full: false });
});

test('the middle row and column need only four songs thanks to the centre', () => {
  assert.deepEqual(lineResult(CARD, played(10, 11, 13, 14)), { lines: 1, full: false });
  assert.deepEqual(lineResult(CARD, played(2, 7, 17, 22)), { lines: 1, full: false });
});

test('four of five in a row is not a line', () => {
  assert.deepEqual(lineResult(CARD, played(0, 1, 2, 3)), { lines: 0, full: false });
});

test('two lines are counted separately', () => {
  assert.deepEqual(lineResult(CARD, played(0, 1, 2, 3, 4, 5, 6, 7, 8, 9)), { lines: 2, full: false });
});

test('all 24 songs is a full house with all 12 lines', () => {
  const all = played(...[...Array(25).keys()].filter(i => i !== 12));
  assert.deepEqual(lineResult(CARD, all), { lines: 12, full: true });
});

test('songs not on the card change nothing', () => {
  assert.deepEqual(lineResult(CARD, new Set([1, 2, 3, 999])), { lines: 0, full: false });
});

/* ---- Seam 3 through the game: who has a line, winners, round end ---- */

const rowOf = (card, r) => card.slice(r * 5, r * 5 + 5).filter(x => x !== null);

test('a new game has 3 rounds of 50 songs and 25 cards per round', () => {
  const s = game();
  const d = derive(s);
  assert.deepEqual(d.pools.map(p => p.length), [50, 50, 50]);
  assert.equal(cardsFor(s, 0).length, 25);
  assert.equal(status(s).now, null);
});

test('next plays the round in its shuffled order', () => {
  const s = run(game(), { type: 'next' }, { type: 'next' });
  const st = status(s);
  assert.equal(st.played.length, 2);
  assert.deepEqual(st.played, st.order.slice(0, 2));
  assert.equal(st.now, st.order[1]);
  assert.equal(st.upNext, st.order[2]);
});

test('completing a row shows that card as having a line, at the song that completed it', () => {
  const s0 = game();
  const card1 = cardsFor(s0, 0)[0];
  const s = playAll(s0, rowOf(card1, 0));
  const hit = status(s).lines.find(l => l.card === 1);
  assert.ok(hit, 'card 1 has a line');
  assert.equal(hit.step, 5);
});

test('only cards in play are watched: spares are ignored until more players join', () => {
  const s0 = game({ players: 22 });
  const spare = cardsFor(s0, 0)[23]; // card 24
  let s = playAll(s0, rowOf(spare, 0));
  assert.equal(status(s).lines.some(l => l.card === 24), false);
  s = run(s, { type: 'players', n: 24 });
  assert.equal(status(s).lines.some(l => l.card === 24), true);
});

test('a winner can be confirmed only if the card has a line', () => {
  const s0 = game();
  const r = reduce(s0, { type: 'confirm', card: 1 });
  assert.equal(r.error, 'no-line');
  assert.equal(r.state, s0);
});

test('card numbers outside the printed set are refused', () => {
  for (const card of [0, 26, -1, 1.5, 'x']) assert.equal(reduce(game(), { type: 'confirm', card }).error, 'no-such-card');
});

test('the same player cannot win twice in a round', () => {
  const s0 = game();
  const c = cardsFor(s0, 0)[0];
  const s = run(playAll(s0, rowOf(c, 0)), { type: 'confirm', card: 1 });
  assert.equal(reduce(s, { type: 'confirm', card: 1 }).error, 'already');
});

// Plays rows of cards 1, 2, 3 in turn and confirms each.
function threeWinners() {
  let s = game();
  const cards = cardsFor(s, 0);
  for (const n of [1, 2, 3]) {
    s = playAll(s, rowOf(cards[n - 1], 0).filter(x => !status(s).played.includes(x)));
    s = run(s, { type: 'confirm', card: n });
  }
  return s;
}

test('the round ends once 3 different players have won', () => {
  const s = threeWinners();
  const st = status(s);
  assert.deepEqual(st.winners.map(w => w.card), [1, 2, 3]);
  assert.equal(st.ended, true);
});

test('the round is not over with 2 winners', () => {
  let s = threeWinners();
  s = run(s, { type: 'unconfirm', card: 3 });
  assert.equal(status(s).ended, false);
});

test('players who complete a line on the deciding song also win', () => {
  // Build a real tie: card 3 and some card k both complete a line on the same song x.
  const base = (() => {
    let s = game();
    const cards = cardsFor(s, 0);
    s = playAll(s, rowOf(cards[0], 0)); s = run(s, { type: 'confirm', card: 1 });
    s = playAll(s, rowOf(cards[1], 0).filter(x => !status(s).played.includes(x))); s = run(s, { type: 'confirm', card: 2 });
    return s;
  })();
  const cards = cardsFor(base, 0);
  const has = (s, c) => status(s).lines.some(l => l.card === c);
  let tried = 0;
  for (let k = 4; k <= 22; k++) for (const line of LINES) {
    const r3 = rowOf(cards[2], 0).filter(x => !status(base).played.includes(x));
    const lk = line.map(i => cards[k - 1][i]).filter(x => x !== null);
    const x = r3.find(song => lk.includes(song));
    if (x === undefined) continue;
    let s = playAll(base, [...new Set([...r3, ...lk])].filter(song => song !== x && !status(base).played.includes(song)));
    if (has(s, 3) || has(s, k)) continue; // someone finished early: not a tie on x
    tried++;
    s = playAll(s, [x]);
    s = run(s, { type: 'confirm', card: 3 });
    const st = status(s);
    assert.equal(st.ended, true);
    assert.ok(st.alsoWin.includes(k), `card ${k} completed on the deciding song too`);
    assert.equal(st.alsoWin.includes(1), false, 'earlier winners are not repeated');
    return;
  }
  assert.fail(`could not build a tie (tried ${tried})`);
});

test('a card that got its line earlier is not an extra winner on the deciding song', () => {
  const s = threeWinners();
  const st = status(s);
  const decider = Math.max(...st.winners.map(w => w.step));
  for (const c of st.alsoWin) assert.equal(st.lines.find(l => l.card === c).step, decider);
});

test('undoing songs takes a line away and marks that winner as no longer valid', () => {
  const s0 = game();
  const c = cardsFor(s0, 0)[0];
  let s = run(playAll(s0, rowOf(c, 0)), { type: 'confirm', card: 1 });
  s = run(s, { type: 'back' });
  const st = status(s);
  assert.equal(st.winners[0].valid, false);
  assert.equal(st.ended, false);
  assert.equal(st.lines.some(l => l.card === 1), false);
});

test('a skipped song does not count for anyone', () => {
  const s0 = game();
  const row = rowOf(cardsFor(s0, 0)[0], 0);
  let s = playAll(s0, row);
  s = run(s, { type: 'skip' }); // last song could not be played
  const st = status(s);
  assert.equal(st.lines.some(l => l.card === 1), false);
  assert.equal(st.played.includes(row[4]), false);
  assert.ok(st.skipped.includes(row[4]));
  assert.equal(st.now, null, 'nothing counts as playing after a skip');
});

test('a skipped song is not offered again as up next, but can be played on purpose', () => {
  let s = run(game(), { type: 'next' }, { type: 'skip' });
  const skipped = status(s).skipped[0];
  assert.notEqual(status(s).upNext, skipped);
  s = run(s, { type: 'play', song: skipped });
  assert.ok(status(s).played.includes(skipped));
});

test('a song can be played only once per round, and only from that round', () => {
  const s = run(game(), { type: 'next' });
  assert.equal(reduce(s, { type: 'play', song: status(s).now }).error, 'already-played');
  const other = derive(s).pools[1][0];
  assert.equal(reduce(s, { type: 'play', song: other }).error, 'not-in-round');
});

test('back at the start and next at the end are refused without changing anything', () => {
  const s = game();
  assert.equal(reduce(s, { type: 'back' }).error, 'nothing-to-undo');
  const pool = derive(s).pools[0];
  const done = playAll(s, pool);
  assert.equal(reduce(done, { type: 'next' }).error, 'round-finished');
});

test('each round keeps its own progress and winners', () => {
  let s = run(game(), { type: 'next' }, { type: 'next' });
  s = run(s, { type: 'round', index: 1 }, { type: 'next' });
  assert.equal(status(s, 1).played.length, 1);
  assert.equal(status(s, 0).played.length, 2);
  s = run(s, { type: 'round', index: 0 });
  assert.equal(status(s).played.length, 2);
  assert.equal(reduce(s, { type: 'round', index: 3 }).error, 'no-such-round');
});

/* ---- Seam 4: locking, settings, memory ---- */

test('once locked, songs, game code and rounds cannot change', () => {
  const s = run(game(), { type: 'lock' });
  for (const patch of [{ songsText: 'x' }, { seed: 'y' }, { rounds: 2 }]) {
    const r = reduce(s, { type: 'setup', patch });
    assert.equal(r.error, 'locked');
    assert.equal(r.state, s);
  }
});

test('while locked, things that do not change printed cards can still change', () => {
  let s = run(game(), { type: 'lock' });
  s = run(s, { type: 'setup', patch: { clipSeconds: 30, players: 23, cardsPerRound: 30 } });
  assert.equal(s.clipSeconds, 30);
  assert.equal(cardsFor(s, 0).length, 30);
});

test('printing fewer cards than players is refused', () => {
  assert.equal(reduce(game(), { type: 'setup', patch: { cardsPerRound: 20 } }).error, 'fewer-cards-than-players');
});

test('clip length is kept within 5–300 seconds', () => {
  assert.equal(run(game(), { type: 'setup', patch: { clipSeconds: 1 } }).clipSeconds, 5);
  assert.equal(run(game(), { type: 'setup', patch: { clipSeconds: 9999 } }).clipSeconds, 300);
});

test('unlocking allows changes again', () => {
  const s = run(game(), { type: 'lock' }, { type: 'unlock' }, { type: 'setup', patch: { seed: 'new' } });
  assert.equal(s.seed, 'new');
});

test('a round with too few songs is reported, not crashed on', () => {
  const s = newGame({ songsText: [...Array(60)].map((_, i) => `S${i} - A`).join('\n'), seed: 'x', rounds: 3 });
  assert.match(derive(s).error, /24 songs/);
  assert.deepEqual(cardsFor(s, 0), []);
});

test('an unknown action is refused', () => {
  assert.equal(reduce(game(), { type: 'explode' }).error, 'unknown-action');
});

test('reduce never changes the state it was given', () => {
  const s = game();
  const copy = JSON.stringify(s);
  reduce(s, { type: 'next' });
  reduce(s, { type: 'setup', patch: { seed: 'z' } });
  assert.equal(JSON.stringify(s), copy);
});

test('a saved game restores to the same cards, progress and winners', () => {
  const s = threeWinners();
  const r = restore(serialize(s));
  assert.equal(r.ok, true);
  assert.deepEqual(cardsFor(r.state, 0), cardsFor(s, 0));
  assert.deepEqual(status(r.state), status(s));
});

test('restoring rejects broken or foreign files with a clear message', () => {
  assert.match(restore('not json').error, /not a music bingo game file/i);
  assert.match(restore('{"hello":1}').error, /not a music bingo game file/i);
  assert.match(restore(JSON.stringify({ app: 'music-bingo', version: 99 })).error, /newer version/i);
  assert.match(restore('').error, /not a music bingo game file/i);
});

test('restoring fills in missing or broken fields with safe defaults', () => {
  const r = restore(JSON.stringify({ app: 'music-bingo', version: 1, songsText: SONGS, seed: 'party', clipSeconds: 'abc', play: 'nope' }));
  assert.equal(r.ok, true);
  assert.equal(r.state.clipSeconds, 45);
  assert.equal(r.state.play.length, 3);
  assert.deepEqual(status(r.state).played, []);
});

test('restoring drops played songs and winners that do not belong to the round', () => {
  const s = game();
  const data = JSON.parse(serialize(s));
  data.play[0] = { played: [{ song: 99999 }, { song: 'x' }, { song: derive(s).pools[0][0] }], winners: [77, 'a'] };
  const r = restore(JSON.stringify(data));
  assert.equal(r.ok, true);
  assert.deepEqual(status(r.state).played, [derive(s).pools[0][0]]);
  assert.deepEqual(status(r.state).winners, []);
});

test('saving to browser storage and loading it back gives the same game', () => {
  const mem = new Map();
  const storage = { setItem: (k, v) => mem.set(k, v), getItem: k => mem.get(k) ?? null };
  const s = run(game(), { type: 'next' });
  assert.equal(saveTo(storage, s), true);
  assert.deepEqual(status(loadFrom(storage)), status(s));
});

test('a browser that blocks storage does not break the game', () => {
  const broken = { setItem() { throw new Error('quota'); }, getItem() { throw new Error('denied'); } };
  assert.equal(saveTo(broken, game()), false);
  assert.equal(loadFrom(broken), null);
  assert.equal(loadFrom(null), null);
});

/* ---- Marking an earlier song as not played (the full song list in Game) ---- */

test('an earlier song can be marked as not played, and back, without moving the current song', () => {
  let s = run(game({ rounds: 1 }), ...Array(6).fill({ type: 'next' }));
  const fifth = s.play[0].played[4].song;
  s = run(s, { type: 'mark', step: 5, skipped: true });
  assert.equal(s.play[0].played.length, 6, 'still on song 6');
  assert.ok(!status(s).played.includes(fifth), 'song 5 no longer counts');
  assert.ok(status(s).skipped.includes(fifth));
  s = run(s, { type: 'mark', step: 5, skipped: false });
  assert.ok(status(s).played.includes(fifth), 'song 5 counts again');
});

test('only songs already reached can be marked', () => {
  const s = run(game({ rounds: 1 }), { type: 'next' }, { type: 'next' });
  assert.equal(reduce(s, { type: 'mark', step: 3, skipped: true }).error, 'not-played-yet');
  assert.equal(reduce(s, { type: 'mark', step: 0, skipped: true }).error, 'not-played-yet');
});

test('marking a song as not played can take away a line, and the winner stops counting', () => {
  let s = game({ rounds: 1, players: 1, cardsPerRound: 1, prizes: 1 });
  const card = cardsFor(s, 0)[0], row = [0, 1, 2, 3, 4].map(i => card[i]);
  s = playAll(s, row);
  s = run(s, { type: 'confirm', card: 1 });
  assert.equal(status(s).ended, true);
  s = run(s, { type: 'mark', step: 3, skipped: true });
  assert.equal(status(s).ended, false);
  assert.equal(status(s).winners[0].valid, false);
});
