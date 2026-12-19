// Seam 5 (screen) in a real browser: the three steps a host goes through, Songs, Prepare, Game,
// on half a laptop screen next to Spotify.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureSongs, serve, launch, measureCells } from './chrome.js';

const ROOT = new URL('../../', import.meta.url).pathname;
let server, chrome, page, songsText;

before(async () => {
  server = await serve(ROOT);
  chrome = await launch();
  page = chrome.page;
  songsText = await fixtureSongs();
});
after(async () => { await chrome?.close(); server?.close(); });
beforeEach(() => { page && (page.errors.length = 0); });

/* ---- helpers ---- */

// An Exportify-style file made from the fixture songs, with made-up Spotify IDs.
const exportCsv = () => 'Track URI,Track Name,Artist Name(s)\n' + songsText.split('\n').filter(l => l && !l.startsWith('#'))
  .map((l, i) => { const [t, a] = l.split(' - '); return `spotify:track:${String(i).padStart(22, 'k')},"${t.replace(/"/g, '""')}","${(a ?? '').replace(/"/g, '""')}"`; }).join('\n');

async function dropFile(name, content) {
  await page.eval((name, content) => {
    const dt = new DataTransfer(); dt.items.add(new File([content], name, { type: 'text/csv' }));
    const input = document.getElementById('csvFile'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  }, name, content);
}
const $eval = (sel, fn = 'textContent') => page.eval((sel, fn) => { const e = document.querySelector(sel); return e ? e[fn] : null; }, sel, fn);
const text = sel => $eval(sel);
const exists = sel => page.eval(sel => !!document.querySelector(sel), sel);
const click = sel => page.eval(sel => { const e = document.querySelector(sel); if (!e) throw new Error('no ' + sel); e.click(); }, sel);
const key = k => page.eval(k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })), k);
const go = async hash => { await page.eval(h => { location.hash = h; }, hash); await new Promise(r => setTimeout(r, 50)); };
const state = () => page.eval(async () => { const C = await import('/src/core.js'); return C.loadFrom(localStorage); });
const at = () => page.eval(async () => { const C = await import('/src/core.js'); const s = C.loadFrom(localStorage); return s.play[s.current].played.length; });

// A first visit: empty browser, nothing chosen yet.
async function empty(width = 720, height = 900) {
  await page.media('screen');
  await page.size(width, height);
  await page.goto(server.url + '/index.html#setup');
  await page.eval(() => localStorage.clear());
  await page.goto(server.url + '/index.html?fresh#setup');
  page.errors.length = 0;
}
// The fixture playlist (83 songs) imported, 2 rounds chosen.
async function songs(width, height) {
  await empty(width, height);
  await dropFile('playlist.csv', exportCsv());
  await page.until(() => /83 songs/.test(document.getElementById('verdict')?.textContent ?? ''));
  await click('[data-rounds="2"]');
}
// Clipboard and print window stand-ins: headless Chrome has neither.
const fakeDevices = () => page.eval(() => {
  window.copied = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied.push(t); } }, configurable: true });
  window.printed = 0;
  window.open = url => { window.printed++; window.printedUrl = url; return {}; };
});
// Songs chosen, both playlists made and the cards printed.
async function prepared(width, height) {
  await songs(width, height);
  await go('#print');
  await fakeDevices();
  for (const r of [0, 1]) {
    await click(`[data-copy="${r}"]`);
    await page.until(new Function(`return !!document.querySelector('[data-made="${r}"]')`));
    await click(`[data-made="${r}"]`);
  }
  await click('[data-print]');
  await click('[data-printed]');
  await go('#host');
}

/* ---- 1 Songs ---- */

test('a first visit asks for players, rounds and the playlist file; the later steps are locked', async () => {
  await empty();
  assert.equal(await $eval('#players', 'value'), '22');
  assert.equal(await page.eval(() => document.querySelectorAll('[data-rounds]').length), 3);
  assert.match(await text('#setup'), /Drop your playlist file here/);
  assert.match(await text('#setup'), /exportify\.app/);
  assert.equal(await page.eval(() => document.getElementById('navPrint').classList.contains('shut')), true);
  assert.equal(await page.eval(() => document.getElementById('navHost').classList.contains('shut')), true);
  await go('#print');
  assert.match(await text('#print'), /Not ready yet/);
  assert.deepEqual(page.errors, []);
});

test('an Exportify file is read; too few songs for 3 rounds offers the rounds that fit', async () => {
  await empty();
  await dropFile('playlist.csv', exportCsv());
  await page.until(() => /83 songs/.test(document.getElementById('verdict')?.textContent ?? ''));
  assert.equal((await state()).rounds, 2, 'a new game starts with 2 rounds');
  assert.match(await text('#verdict'), /Enough for 2 rounds/);
  await click('.big-choice[data-rounds="3"]');
  assert.match(await text('#verdict'), /83 songs from playlist\.csv is not enough for 3 rounds/);
  await click('#verdict [data-rounds="2"]');
  assert.match(await text('#verdict'), /Enough for 2 rounds/);
  assert.equal((await state()).rounds, 2);
  assert.equal(await page.eval(() => document.getElementById('toPrepare').classList.contains('acc')), true, 'next step is the accent');
  assert.equal(await page.eval(() => document.getElementById('navPrint').classList.contains('shut')), false);
});

test('a file that is not a playlist is refused next to the playlist, and the songs are kept', async () => {
  await songs();
  await dropFile('contacts.csv', 'name,email\nAnna,a@b.c');
  await page.until(() => /no song title column/.test(document.getElementById('setup').textContent));
  assert.match(await text('#verdict'), /83 songs/);
});

test('the settings show their values by the Rounds heading and change how many songs are needed', async () => {
  await songs();
  assert.match(await text('#settingsBtn'), /45 s per song · 15 min rounds · 3 winners/);
  await click('#settingsBtn');
  await page.eval(() => { const i = document.getElementById('roundMin'); i.value = '10'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.match(await text('#settingsBtn'), /10 min rounds/);
  const s = await state();
  assert.equal(s.roundMinutes, 10);
  assert.match(await text('#needLine'), /Each round needs about \d+ songs/);
});

test('cards per round follow the number of players, with three spares', async () => {
  await songs();
  await page.eval(() => { const i = document.getElementById('players'); i.value = '30'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  const s = await state();
  assert.equal(s.players, 30);
  assert.equal(s.cardsPerRound, 33);
});

/* ---- 2 Prepare ---- */

test('each playlist: copy its songs in play order, then confirm it was created; the next one becomes the accent', async () => {
  await songs();
  await go('#print');
  await fakeDevices();
  assert.equal(await page.eval(() => document.querySelector('[data-copy="0"]').classList.contains('acc')), true);
  assert.equal(await page.eval(() => document.querySelector('[data-copy="1"]').classList.contains('acc')), false);
  await click('[data-copy="0"]');
  await page.until(() => window.copied.length === 1);
  const r = await page.eval(async () => {
    const C = await import('/src/core.js'), s = C.loadFrom(localStorage);
    const want = C.orderFor(s, 0).map(i => 'https://open.spotify.com/track/' + C.derive(s).songs[i].uri.split(':')[2]);
    return { got: window.copied[0].split('\n'), want, locked: s.locked };
  });
  assert.deepEqual(r.got, r.want);
  assert.equal(r.locked, true, 'songs are fixed once a playlist is copied');
  assert.match(await text('#print'), /name it Bingo Round 1/);
  await click('[data-made="0"]');
  assert.match(await text('[data-round="0"]'), /✓ Bingo Round 1 · \d+ songs/);
  assert.equal(await page.eval(() => document.querySelector('[data-copy="1"]').classList.contains('acc')), true);
});

test('printing asks for confirmation, and only then the game unlocks', async () => {
  await songs();
  await go('#print');
  await fakeDevices();
  for (const r of [0, 1]) { await click(`[data-copy="${r}"]`); await page.until(new Function(`return !!document.querySelector('[data-made="${r}"]')`)); await click(`[data-made="${r}"]`); }
  await click('[data-print]');
  assert.equal(await page.eval(() => window.printed), 1);
  assert.equal(await page.eval(() => document.getElementById('navHost').classList.contains('shut')), true);
  await click('[data-printed]');
  assert.match(await text('#print'), /✓ 50 cards printed/);
  assert.equal(await page.eval(() => document.getElementById('navHost').classList.contains('shut')), false);
  assert.equal(await page.eval(() => document.getElementById('toGame').classList.contains('acc')), true);
});

test('the game says what is missing until preparation is done, with a way to start anyway', async () => {
  await songs();
  await go('#host');
  assert.match(await text('#host'), /First make the playlists “Bingo Round 1” and “Bingo Round 2”, and print the cards/);
  await click('#startAnyway');
  assert.match(await text('#host'), /Before Round 1/);
});

test('once cards are printed, the songs page explains the lock next to the playlist, and can unlock', async () => {
  await prepared();
  await go('#setup');
  assert.equal(await page.eval(() => document.getElementById('lockNote').closest('.step').querySelector('h2').textContent), 'Playlist');
  assert.equal(await page.eval(() => [...document.querySelectorAll('.big-choice')].every(b => b.disabled)), true);
  await click('#unlock');
  assert.equal((await state()).locked, false);
  await go('#print');
  assert.equal(await exists('[data-made]'), false);
  assert.equal(await exists('[data-copy="0"]'), true, 'playlists need making again');
});

/* ---- Game file (small links at the bottom of 1 Songs) ---- */

// Catches the downloaded file's text instead of saving it.
const download = async () => {
  await page.eval(() => {
    window.downloaded = null;
    HTMLAnchorElement.prototype.click = function () { if (this.download) fetch(this.href).then(r => r.text()).then(t => { window.downloaded = { name: this.download, text: t }; }); };
  });
  await click('#saveGame');
  await page.until(() => !!window.downloaded);
  return page.eval(() => window.downloaded);
};
async function openGame(content) {
  await page.eval(content => {
    const dt = new DataTransfer(); dt.items.add(new File([content], 'game.json', { type: 'application/json' }));
    const input = document.getElementById('gameFile'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  }, content);
  await new Promise(r => setTimeout(r, 300));
}

test('game file links are small, at the bottom of Songs, and only offer a download once there is a game', async () => {
  await empty();
  assert.equal(await exists('#saveGame'), false);
  assert.equal(await exists('label[for="gameFile"]'), true);
  await dropFile('playlist.csv', exportCsv());
  await page.until(() => /83 songs/.test(document.getElementById('verdict')?.textContent ?? ''));
  const r = await page.eval(() => {
    const g = document.querySelector('.gamefile'), last = document.querySelector('#setup').lastElementChild;
    return { last: g === last, acc: !!g.querySelector('.acc'), small: parseFloat(getComputedStyle(g).fontSize) <= 14, save: !!g.querySelector('#saveGame') };
  });
  assert.deepEqual(r, { last: true, acc: false, small: true, save: true });
});

test('a game file carries the game to another browser: songs, cards, played songs, winners and preparation', async () => {
  await prepared();
  await click('#startBtn');
  for (let i = 0; i < 5; i++) await key('ArrowRight');
  await click('#skipBtn');
  await go('#setup');
  const before = await state();
  const file = await download();
  assert.match(file.name, /^music-bingo-game-.+\.json$/);
  await empty();
  await openGame(file.text);
  const after = await state();
  assert.equal(after.seed, before.seed);
  assert.equal(after.songsText, before.songsText);
  assert.deepEqual(after.play, before.play);
  assert.equal(await page.eval(() => document.getElementById('navHost').classList.contains('shut')), false, 'playlists made and cards printed come along');
  await go('#host');
  assert.equal(await at(), 6);
  assert.match(await text('#songWindow .now'), /Didn’t play/);
});

test('a wrong game file is refused and the current game is kept', async () => {
  await songs();
  const before = await state();
  await openGame('{"hello":1}');
  assert.match(await text('#toast'), /not a music bingo game file/i);
  assert.deepEqual(await state(), before);
});

test('opening a game file over another game asks first', async () => {
  await songs();
  const file = await download();
  await songs();
  const other = await state();
  await page.eval(() => { window.confirm = () => false; });
  await openGame(file.text);
  assert.equal((await state()).seed, other.seed, 'kept when the host says no');
  await page.eval(() => { window.confirm = () => true; });
  await openGame(file.text);
  assert.equal((await state()).seed, JSON.parse(file.text).seed);
});

test('an older copy of the same game does not roll back progress unless the host agrees', async () => {
  await prepared();
  await go('#setup');
  const file = await download();
  await go('#host');
  await click('#startBtn');
  for (let i = 0; i < 5; i++) await key('ArrowRight');
  await go('#setup');
  await page.eval(() => { window.confirm = () => false; });
  await openGame(file.text);
  assert.equal(await at(), 6, 'progress kept');
});

test('the card sheet opens as a page of its own, so Safari can save it as a PDF', async () => {
  await songs();
  await go('#print');
  await fakeDevices();
  for (const r of [0, 1]) { await click(`[data-copy="${r}"]`); await page.until(new Function(`return !!document.querySelector('[data-made="${r}"]')`)); await click(`[data-made="${r}"]`); }
  await click('[data-print]');
  const url = await page.eval(() => window.printedUrl);
  assert.match(url, /^blob:/, 'a real address, not an empty window');
  const html = await page.eval(u => fetch(u).then(r => r.text()), url);
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.equal((html.match(/class="pg"/g) || []).length, 26, '25 cards per round, two per sheet, 2 rounds');
});

/* ---- 3 Game ---- */

test('a round starts with a checklist: cards, the playlist with shuffle off, the first song', async () => {
  await prepared();
  assert.match(await text('#host'), /Before Round 1/);
  assert.match(await text('#host'), /shuffle off/);
  assert.equal(await page.eval(() => document.querySelectorAll('#host .acc').length), 1, 'one accent: the start button');
  assert.equal(await page.eval(() => document.getElementById('startBtn').classList.contains('acc')), true);
  await click('#startBtn');
  assert.equal(await at(), 1);
  assert.match(await text('#songWindow .now'), /Now playing/);
});

test('arrow keys and buttons move between songs; Space does not', async () => {
  await prepared();
  await click('#startBtn');
  for (let i = 0; i < 4; i++) await key('ArrowRight');
  assert.equal(await at(), 5);
  await key(' ');
  assert.equal(await at(), 5, 'Space does nothing');
  await key('ArrowLeft');
  assert.equal(await at(), 4);
  await click('#nextBtn');
  await click('#nextBtn');
  await click('#backBtn');
  assert.equal(await at(), 5);
  assert.match(await text('#songWindow .now .n'), /^5$/, 'number matches the # in Spotify');
});

test('the song window shows played, not played and now playing, and a song can be marked as not played', async () => {
  await prepared();
  await click('#startBtn');
  for (let i = 0; i < 3; i++) await key('ArrowRight');
  await click('#skipBtn');
  await key('ArrowRight');
  const rows = await page.eval(() => [...document.querySelectorAll('#songWindow li')].map(l => l.querySelector('.st').textContent));
  assert.deepEqual(rows.slice(0, 5), ['Played', 'Played', 'Didn’t play', 'Now playing', '']);
});

test('the full song list opens at the current song, marks an earlier song, jumps, and closes', async () => {
  await prepared();
  await click('#startBtn');
  for (let i = 0; i < 11; i++) await key('ArrowRight');
  await click('#allLink');
  assert.equal(await page.eval(() => document.querySelectorAll('#allSongs li').length), 42);
  await click('#allSongs [data-mark="5"]');
  let s = await state();
  assert.equal(s.play[0].played.length, 12, 'still on song 12');
  assert.equal(s.play[0].played[4].skipped, true);
  await click('#allSongs li[data-jump="9"] .tt');
  assert.equal(await at(), 9);
  assert.equal(await exists('#allSongs'), false);
  await click('#allLink');
  await click('#backToNow');
  assert.equal(await exists('#allSongs'), false);
});

test('checking a card: no line yet, or a line in the accent with Confirm winner; three winners end the round', async () => {
  await prepared();
  await click('#startBtn');
  const check = n => page.eval(n => { const i = document.getElementById('checkNo'); i.value = String(n); i.dispatchEvent(new Event('input', { bubbles: true })); }, n);
  await check(1);
  assert.match(await text('#checkOut'), /Card 1: no line yet/);
  await check(99);
  assert.match(await text('#checkOut'), /There is no card 99/);
  // Play until three cards have a line, then confirm them.
  for (let guard = 0; guard < 42; guard++) {
    const lines = await page.eval(async () => { const C = await import('/src/core.js'); return C.status(C.loadFrom(localStorage)).lines.map(l => l.card); });
    if (lines.length >= 3) break;
    await key('ArrowRight');
  }
  const cards = await page.eval(async () => { const C = await import('/src/core.js'); return C.status(C.loadFrom(localStorage)).lines.map(l => l.card).slice(0, 3); });
  for (const c of cards) {
    await check(c);
    assert.match(await text('#checkOut'), new RegExp(`Card ${c} has a line`));
    assert.equal(await page.eval(() => document.querySelectorAll('#checkOut .cell.won').length >= 4), true, 'the line is shown');
    await click('#confirmBtn');
  }
  assert.match(await text('#wins'), new RegExp(cards.map(c => `Card ${c}`).join('')));
  assert.match(await text('#ended'), /Round 1 is over/);
  await click('#nextRound');
  assert.match(await text('#host'), /Before Round 2/);
});

// Half of a MacBook screen beside Spotify, at the display settings people use:
// default scaling with the Dock showing (smallest), default, and "More Space".
const LAPTOPS = [[716, 690, 'default, Dock showing'], [716, 760, 'default'], [840, 875, 'More Space']];
const inView = sels => page.eval(sels => {
  const nav = document.querySelector('header').getBoundingClientRect().bottom;
  return Object.fromEntries(sels.map(s => { const e = document.querySelector(s); const b = e?.getBoundingClientRect(); return [s, !!b && b.top >= nav - 1 && b.bottom <= innerHeight && b.right <= innerWidth]; }));
}, sels);
const typeCard = n => page.eval(n => { const i = document.getElementById('checkNo'); i.value = n; i.dispatchEvent(new Event('input', { bubbles: true })); }, String(n));
// A card with a line in round 1: play songs until card 1 has one.
async function cardWithLine() {
  for (let i = 0; i < 40; i++) {
    const has = await page.eval(async () => { const C = await import('/src/core.js'); const s = C.loadFrom(localStorage); const c = C.cardsFor(s, 0)[0]; const played = new Set(s.play[0].played.filter(e => !e.skipped).map(e => e.song)); return C.lineResult(c, played).lines > 0; });
    if (has) return 1;
    await key('ArrowRight');
  }
  throw new Error('card 1 never got a line');
}

for (const [w, h, label] of LAPTOPS) {
  test(`on half a laptop screen (${label}, ${w}×${h}) the game fits: song window, Next and the card box, no sideways scrolling`, async () => {
    await prepared(w, h);
    await click('#startBtn');
    for (let i = 0; i < 5; i++) await key('ArrowRight');
    assert.deepEqual(await inView(['#songWindow .now', '#nextBtn', '#checkNo']), { '#songWindow .now': true, '#nextBtn': true, '#checkNo': true });
    assert.equal(await page.eval(() => document.documentElement.scrollWidth > innerWidth), false);
  });

  test(`on half a laptop screen (${label}) a checked card is shown whole, with its verdict and Confirm winner`, async () => {
    await prepared(w, h);
    await click('#startBtn');
    const n = await cardWithLine();
    await typeCard(n);
    await new Promise(r => setTimeout(r, 200));
    assert.deepEqual(await inView(['#checkNo', '#checkOut .verdict', '#confirmBtn', '#checkOut .card']),
      { '#checkNo': true, '#checkOut .verdict': true, '#confirmBtn': true, '#checkOut .card': true });
    const m = await page.eval(measureCells, '#checkOut .card', 6.75);
    assert.equal(m.cells, 24);
    assert.deepEqual(m.overflow, [], 'every title fits its square');
  });
}

test('after checking a card, Back to the songs and Confirm winner both return to the song window', async () => {
  await prepared(716, 690);
  await click('#startBtn');
  await typeCard(5);
  await click('#closeCheck');
  assert.equal(await text('#checkNo') ?? '', '');
  assert.deepEqual(await inView(['#songWindow .now', '#nextBtn']), { '#songWindow .now': true, '#nextBtn': true });
  await typeCard(await cardWithLine());
  await click('#confirmBtn');
  assert.deepEqual(await inView(['#songWindow .now', '#nextBtn']), { '#songWindow .now': true, '#nextBtn': true });
});

test('the centre square of a checked card is inverted on screen too', async () => {
  await prepared();
  await click('#startBtn');
  await typeCard(1);
  const c = await page.eval(() => { const e = document.querySelector('#checkOut .cell.centre'); return [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('.bingo3')).color]; });
  assert.deepEqual(c, ['rgb(0, 0, 0)', 'rgb(255, 255, 255)']);
});

test('progress survives a reload', async () => {
  await prepared();
  await click('#startBtn');
  for (let i = 0; i < 3; i++) await key('ArrowRight');
  const before = await text('#songWindow .now .tt b');
  await page.goto(server.url + '/index.html#host');
  assert.equal(await text('#songWindow .now .tt b'), before);
  assert.equal(await at(), 4);
});

test('no script errors on any step', async () => {
  await prepared();
  for (const v of ['#setup', '#print', '#host', '#setup']) await go(v);
  await click('#startBtn');
  assert.deepEqual(page.errors, []);
});
