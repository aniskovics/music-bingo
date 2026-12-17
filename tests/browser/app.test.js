// Seam 5 (screen) and Seam 4 in a real browser: preview, card checker, host flow, memory, moving laptops.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

// Fresh app with the fixture songs typed into the Songs view.
async function fresh(width = 1280, height = 900, mobile = false) {
  await page.media('screen');
  await page.size(width, height, mobile);
  await page.goto(server.url + '/index.html#setup');
  await page.eval(() => localStorage.clear());
  await page.goto(server.url + '/index.html?fresh#setup');
  await page.eval(text => {
    const ta = document.getElementById('songs');
    ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true }));
  }, songsText);
  page.errors.length = 0;
}
const click = id => page.eval(id => document.getElementById(id).click(), id);
const played = () => page.eval(async () => { const C = await import('/src/core.js'); return C.status(C.loadFrom(localStorage)).played.length; });
const text = id => page.eval(id => document.getElementById(id).textContent, id);
const go = async hash => { await page.eval(h => { location.hash = h; }, hash); await new Promise(r => setTimeout(r, 50)); };

beforeEach(() => { page && (page.errors.length = 0); });

for (const [name, w, h, mobile] of [['laptop', 1280, 900, false], ['phone', 375, 812, true]]) {
  test(`preview cards fit every title on a ${name} screen`, async () => {
    await fresh(w, h, mobile);
    await go('#print');
    const m = await page.eval(measureCells, '#previews .card', 6.75);
    assert.equal(m.cells, 3 * 24);
    assert.deepEqual(m.overflow, []);
    assert.deepEqual(m.badCentres, []);
    for (const b of m.brokenWords) assert.match(b, /^Supercalifragilisticexpialidocious/);
    const wide = await page.eval(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(wide, false, 'no sideways scrolling');
  });
}

test('the summary counts songs and rounds', async () => {
  await fresh();
  assert.match(await text('summary'), /83songs/);
  assert.match(await text('problems'), /Only 27 songs per round/);
});

test('Next plays songs in order; Undo and Couldn\'t play work; keys work', async () => {
  await fresh();
  await go('#host');
  assert.equal(await text('nowTitle'), 'Press Next to start');
  const upNext = await page.eval(() => document.getElementById('upNext').querySelector('.t').textContent.trim());
  await click('nextBtn');
  assert.equal(await text('nowTitle'), upNext);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  assert.equal(await played(), 2);
  assert.equal(await text('posNo'), '2');
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  assert.equal(await played(), 1);
  assert.equal(await text('posNo'), '1');
  await click('skipBtn');
  assert.equal(await played(), 0);
  assert.equal(await text('posNo'), '–');
  assert.equal(await text('nowTitle'), '—');
  assert.deepEqual(page.errors, []);
});

test('a card with a line appears, can be confirmed, and the round ends after 3 winners', async () => {
  await fresh();
  await go('#host');
  for (let i = 0; i < 30 && !(await page.eval(() => document.querySelectorAll('[data-confirm]').length >= 3)); i++) await click('nextBtn');
  for (let i = 0; i < 3; i++) await page.eval(() => document.querySelector('[data-confirm]').click());
  assert.equal(await text('winCount'), '3 / 3');
  assert.equal(await page.eval(() => document.getElementById('ended').hidden), false);
  assert.match(await text('ended'), /Round over/);
});

test('the card checker shows played squares and fits titles', async () => {
  await fresh();
  await go('#host');
  for (let i = 0; i < 10; i++) await click('nextBtn');
  await page.eval(() => { const i = document.getElementById('checkNo'); i.value = '5'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  const r = await page.eval(() => ({ hits: document.querySelectorAll('#checkOut .cell.hit').length, title: document.querySelector('#checkOut .ctop span').textContent }));
  assert.equal(r.title, 'Round 1 · No. 5');
  assert.ok(r.hits >= 0 && r.hits <= 10);
  const m = await page.eval(measureCells, '#checkOut .card', 6.75);
  assert.deepEqual(m.overflow, []);
  await page.eval(() => { const i = document.getElementById('checkNo'); i.value = '99'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.match(await text('checkOut'), /No card 99/);
});

test('progress survives a reload and a browser restart of the page', async () => {
  await fresh();
  await go('#host');
  for (let i = 0; i < 4; i++) await click('nextBtn');
  const before = await text('nowTitle');
  await page.goto(server.url + '/index.html#host');
  assert.equal(await text('nowTitle'), before);
  assert.equal(await played(), 4);
  assert.equal(await text('posNo'), '4');
});

test('printing fixes songs and rounds', async () => {
  await fresh();
  await go('#print');
  await page.eval(() => { window.open = () => ({ document: { write() {}, close() {} } }); });
  await click('printBtn');
  await go('#setup');
  const r = await page.eval(() => ({ songs: document.getElementById('songs').disabled, rounds: [...document.querySelectorAll('#roundsPick input')].every(i => i.disabled), note: document.getElementById('lockNote').hidden }));
  assert.deepEqual(r, { songs: true, rounds: true, note: false });
});

test('a game exported on one laptop imports on another with identical cards and progress', async () => {
  await fresh();
  await go('#host');
  for (let i = 0; i < 6; i++) await click('nextBtn');
  const exported = await page.eval(async () => (await import('/src/core.js')).serialize(JSON.parse(localStorage.getItem('music-bingo'))));
  const card7 = await page.eval(async () => { const C = await import('/src/core.js'); return C.cardsFor(C.loadFrom(localStorage), 0)[6]; });
  // "Other laptop": empty storage, then import the file through the Import button.
  await page.eval(() => localStorage.clear());
  await page.goto(server.url + '/index.html?other#print');
  await page.eval(json => {
    const dt = new DataTransfer(); dt.items.add(new File([json], 'game.json', { type: 'application/json' }));
    const input = document.getElementById('importFile'); input.files = dt.files; input.dispatchEvent(new Event('change'));
  }, exported);
  await page.until(() => location.hash === '#host');
  assert.equal(await text('posNo'), '6');
  const after = await page.eval(async () => { const C = await import('/src/core.js'); return C.cardsFor(C.loadFrom(localStorage), 0)[6]; });
  assert.deepEqual(after, card7);
});

test('importing a wrong file shows a message and keeps the current game', async () => {
  await fresh();
  await go('#print');
  await page.eval(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['{"nope":1}'], 'x.json'));
    const input = document.getElementById('importFile'); input.files = dt.files; input.dispatchEvent(new Event('change'));
  });
  await page.until(() => !document.getElementById('toast').hidden);
  assert.match(await text('toast'), /not a music bingo game file/);
  assert.match(await page.eval(() => localStorage.getItem('music-bingo')), /Bohemian/);
});

test('no script errors on any view', async () => {
  await fresh();
  for (const v of ['#setup', '#print', '#host']) await go(v);
  assert.deepEqual(page.errors, []);
});

/* ---- Round playlists: file import, copy links, half-screen host ---- */

// An Exportify-style file made from the fixture songs, with made-up Spotify IDs.
const exportCsv = () => 'Track URI,Track Name,Artist Name(s)\n' + songsText.split('\n').filter(l => l && !l.startsWith('#'))
  .map((l, i) => { const [t, a] = l.split(' - '); return `spotify:track:${String(i).padStart(22, 'k')},"${t.replace(/"/g, '""')}","${(a ?? '').replace(/"/g, '""')}"`; }).join('\n');

async function dropFile(id, name, content) {
  await page.eval((id, name, content) => {
    const dt = new DataTransfer(); dt.items.add(new File([content], name, { type: 'text/csv' }));
    const input = document.getElementById(id); input.files = dt.files; input.dispatchEvent(new Event('change'));
  }, id, name, content);
}

test('an Exportify file fills the song list with linked songs', async () => {
  await fresh();
  await page.eval(() => { const t = document.getElementById('songs'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await dropFile('csvFile', 'playlist.csv', exportCsv());
  await page.until(() => /83songs/.test(document.getElementById('summary').textContent));
  assert.match(await text('summary'), /100%linked to Spotify/);
  assert.match(await text('toast'), /Imported 83 songs/);
  // 83 songs: 2 rounds come closest to 15-minute rounds, so they are selected.
  assert.equal(await page.eval(async () => (await import('/src/core.js')).loadFrom(localStorage).rounds), 2);
});

test('a wrong file is refused with a message and the list is kept', async () => {
  await fresh();
  await dropFile('csvFile', 'contacts.csv', 'name,email\nAnna,a@b.c');
  await page.until(() => !document.getElementById('toast').hidden);
  assert.match(await text('toast'), /no song title column/);
  assert.match(await text('summary'), /83songs/);
});

test('copy links puts each round in play order on the clipboard and locks the game', async () => {
  await fresh();
  await dropFile('csvFile', 'playlist.csv', exportCsv());
  await page.until(() => /100%/.test(document.getElementById('summary').textContent));
  await go('#print');
  await page.eval(() => { window.copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied.push(t); } }, configurable: true }); });
  await page.eval(() => document.querySelector('[data-copy="1"]').click());
  await page.until(() => window.copied.length === 1);
  const r = await page.eval(async () => {
    const C = await import('/src/core.js'), s = C.loadFrom(localStorage);
    const want = C.orderFor(s, 1).map(i => 'https://open.spotify.com/track/' + C.derive(s).songs[i].uri.split(':')[2]);
    return { got: window.copied[0].split('\n'), want, locked: s.locked, label: document.querySelector('[data-copy="1"]').textContent };
  });
  assert.deepEqual(r.got, r.want);
  assert.equal(r.locked, true);
  assert.equal(r.label, 'Copied ✓');
});

test('songs without a Spotify link are flagged on the playlist step', async () => {
  await fresh(); // fixture typed in by hand: no links at all
  await go('#print');
  assert.match(await text('links'), /without a Spotify link/);
});

test('on half a laptop screen the host view fits: number, song, Next and winners without scrolling sideways', async () => {
  await fresh(720, 820);
  await go('#host');
  for (let i = 0; i < 3; i++) await click('nextBtn');
  const r = await page.eval(() => {
    const vis = id => { const b = document.getElementById(id).getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.right <= innerWidth; };
    return { pos: vis('posNo'), title: vis('nowTitle'), next: vis('nextBtn'), winners: vis('winCount'), wide: document.documentElement.scrollWidth > innerWidth };
  });
  assert.deepEqual(r, { pos: true, title: true, next: true, winners: true, wide: false });
});

test('the song number matches the playlist position, also after a song that could not play', async () => {
  await fresh(720, 820);
  await go('#host');
  await click('nextBtn'); await click('nextBtn');
  assert.equal(await text('posNo'), '2');
  await click('skipBtn');
  assert.equal(await text('posNo'), '–');
  assert.match(await text('upNext'), /^#3 /);
  await click('nextBtn');
  assert.equal(await text('posNo'), '3');
  assert.match(await text('playlistName'), /Bingo Round 1/);
});

/* ---- Redesign: round choice, preparation checklist, round over ---- */

test('the round choices show songs per round, a length estimate, and suggest one', async () => {
  await fresh(720, 780);
  const r = await page.eval(() => [...document.querySelectorAll('#roundsPick .choice')].map(c => ({
    text: c.textContent.replace(/\s+/g, ' ').trim(), disabled: c.querySelector('input').disabled })));
  // 83 songs: 1 round of 83, 2 of 41–42, 3 of 27–28, 4 of 20 (too few for a 24-square card).
  assert.match(r[0].text, /83 songs each · about \d+ min a round/);
  assert.match(r[1].text, /2 rounds\s*suggested\s*41–42 songs each/);
  assert.match(r[2].text, /27–28 songs each/);
  assert.match(r[3].text, /too few for a card/);
  assert.deepEqual(r.map(x => x.disabled), [false, false, false, true]);
  await page.eval(() => document.querySelector('#roundsPick input[value="2"]').click());
  assert.equal(await page.eval(async () => (await import('/src/core.js')).loadFrom(localStorage).rounds), 2);
});

test('the preparation checklist remembers what is done after a reload', async () => {
  await fresh(720, 780);
  await go('#print');
  assert.match(await text('prepProgress'), /0 of 2 done/);
  for (const r of [0, 1, 2]) await page.eval(r => document.querySelector(`[data-done="${r}"]`).click(), r);
  await page.eval(() => { window.open = () => ({ document: { write() {}, close() {} } }); });
  await click('printBtn');
  await page.goto(server.url + '/index.html#print');
  assert.match(await text('prepProgress'), /Ready to host ✓/);
  assert.equal(await text('tagLists'), 'Done ✓');
  assert.equal(await page.eval(() => document.getElementById('navPrint').classList.contains('done')), true);
});

test('when a round is over, the host is told the winners and can start the next round', async () => {
  await fresh(720, 780);
  await go('#host');
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 40 && !(await page.eval(() => !!document.querySelector('[data-confirm]:not([disabled])'))); i++) await click('nextBtn');
    await page.eval(() => document.querySelector('[data-confirm]').click());
  }
  assert.match(await text('endedText'), /Round over · winners: card \d+, \d+, \d+/);
  assert.match(await text('endedText'), /Bingo Round 2/);
  assert.equal(await page.eval(() => document.getElementById('nextBtn').classList.contains('pri')), false);
  await click('nextRound');
  assert.match(await text('playlistName'), /Bingo Round 2/);
  assert.equal(await text('posNo'), '–');
  assert.equal(await text('winCount'), '0 / 3');
});

test('the planner turns seconds per song and minutes per round into songs needed', async () => {
  await fresh(720, 780);
  const set = (id, v) => page.eval((id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); }, id, v);
  const needed = async () => +(await text('need')).match(/about (\d+) songs per round/)[1];
  await set('clip', 45); await set('roundMin', 15);
  const base = await needed();
  assert.ok(base >= 45 && base <= 56, `15 min at 45 s: ${base}`);
  // The fixture has 83 songs and 2 + backup rounds: short of what 15-minute rounds need.
  assert.match(await text('need'), new RegExp(`so ${base * 3} for 2 \\+ backup\\. You have 83 \\(${base * 3 - 83} short`));
  await set('roundMin', 25);
  assert.ok(await needed() > base);
  await set('clip', 30);
  assert.ok(await needed() > base);
  // The host countdown uses the same seconds per song.
  assert.equal(await page.eval(async () => (await import('/src/core.js')).loadFrom(localStorage).clipSeconds), 30);
});

test('a first-time host sees what the tool does, and cards follow the number of players', async () => {
  await page.media('screen'); await page.size(720, 780);
  await page.goto(server.url + '/index.html#setup');
  await page.eval(() => localStorage.clear());
  await page.goto(server.url + '/index.html?new#setup');
  assert.match(await text('intro'), /Turn a Spotify playlist into printed bingo cards/);
  assert.equal(await page.eval(() => !!document.getElementById('seed')), false, 'no game code to think about');
  await page.eval(() => { const i = document.getElementById('players'); i.value = '30'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.match(await text('cardsNote'), /^33 cards per round/);
  assert.equal(await page.eval(async () => (await import('/src/core.js')).loadFrom(localStorage).cardsPerRound), 33);
});
