// Seam 5 (screen) and Seam 4 in a real browser: preview, card checker, host flow, memory, moving laptops.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serve, launch, measureCells } from './chrome.js';

const ROOT = new URL('../../', import.meta.url).pathname;
let server, chrome, page, songsText;

before(async () => {
  server = await serve(ROOT);
  chrome = await launch();
  page = chrome.page;
  songsText = await readFile(new URL('../fixtures/songs.txt', import.meta.url), 'utf8');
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
  const upNext = await page.eval(() => document.getElementById('upNext').firstChild.textContent.trim());
  await click('nextBtn');
  assert.equal(await text('nowTitle'), upNext);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  assert.match(await text('count'), /song 2 of/);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  assert.match(await text('count'), /song 1 of/);
  await click('skipBtn');
  assert.match(await text('count'), /song 0 of/);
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
  assert.match(await text('count'), /song 4 of/);
});

test('printing locks songs, game code and rounds', async () => {
  await fresh();
  await go('#print');
  await page.eval(() => { window.open = () => ({ document: { write() {}, close() {} } }); });
  await click('printBtn');
  await go('#setup');
  const r = await page.eval(() => ({ songs: document.getElementById('songs').disabled, seed: document.getElementById('seed').disabled, note: document.getElementById('lockNote').hidden }));
  assert.deepEqual(r, { songs: true, seed: true, note: false });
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
  assert.match(await text('count'), /song 6 of/);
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
