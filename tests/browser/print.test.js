// Seam 5: the printed A4 sheets, measured in a real browser with print styles.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fixtureSongs, serve, launch, measureCells } from './chrome.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const MM = 96 / 25.4;
let server, chrome, page, songsText;

before(async () => {
  server = await serve(ROOT);
  chrome = await launch();
  page = chrome.page;
  songsText = await fixtureSongs();
});
after(async () => { await chrome?.close(); server?.close(); });

// Builds the print document in the page (same code as the app) and opens it with print styles.
async function openPrint(over = {}, rounds = [0, 1, 2]) {
  await page.goto(server.url + '/tests/browser/blank.html');
  const html = await page.eval(async (songsText, over, rounds) => {
    const C = await import('/src/core.js'), P = await import('/src/print.js');
    return P.printDocument(C.newGame({ songsText, seed: 'print-test', ...over }), rounds);
  }, songsText, over, rounds);
  server.put('/print.html', html);
  await page.media('print');
  await page.size(794, 1123);
  await page.goto(server.url + '/print.html');
  await page.until(() => document.body.dataset.fitted === '1');
}

test('every card of every round is printed, two per A4 sheet, plus a host sheet per round', async () => {
  await openPrint();
  const r = await page.eval(() => ({
    sheets: document.querySelectorAll('.pg').length,
    cards: [...document.querySelectorAll('.card .ctop span')].map(s => s.textContent),
    hosts: [...document.querySelectorAll('.host .ctop b')].map(b => b.textContent),
  }));
  assert.equal(r.sheets, 3 * 13);
  assert.equal(r.cards.length, 75);
  assert.equal(r.cards[0], 'Round 1 · No. 1');
  assert.equal(r.cards[24], 'Round 1 · No. 25');
  assert.equal(r.cards[25], 'Round 2 · No. 1');
  assert.deepEqual(r.hosts, ['Host sheet · Round 1', 'Host sheet · Round 2', 'Host sheet · Round 3']);
});

test('sheets are A4 (a hair short, for Safari) and each card stays at least 6 mm clear of the cut line and edges', async () => {
  await openPrint();
  const r = await page.eval(() => [...document.querySelectorAll('.pg')].map(pg => {
    const p = pg.getBoundingClientRect();
    return { w: p.width, h: p.height, gaps: [...pg.querySelectorAll('.slot')].filter(s => s.firstElementChild).map(s => {
      const a = s.getBoundingClientRect(), c = s.firstElementChild.getBoundingClientRect();
      return Math.min(c.left - a.left, a.right - c.right, c.top - a.top, a.bottom - c.bottom);
    }) };
  }));
  for (const sheet of r) {
    assert.ok(Math.abs(sheet.w / MM - 210) < 0.5, `width ${sheet.w / MM} mm`);
    assert.ok(sheet.h / MM >= 296 && sheet.h / MM < 297, `height ${sheet.h / MM} mm`);
    for (const g of sheet.gaps) assert.ok(g / MM >= 6, `card only ${(g / MM).toFixed(1)} mm from the cut`);
  }
});

test('every title fits its square whole, never split mid-word, at 6.5 pt or more', async () => {
  await openPrint();
  const m = await page.eval(measureCells, '.card', 6.5);
  assert.equal(m.cells, 75 * 24);
  assert.deepEqual(m.overflow, []);
  assert.deepEqual(m.tooSmall, []);
  // Only a word too long for a square even at the smallest size may be split (hyphenated).
  for (const w of m.brokenWords) assert.match(w, /^Supercalifragilisticexpialidocious in/);
  // Only exceptionally long words may go under 8 pt.
  for (const t of m.under8pt) assert.match(t, /Supercalifragilisticexpialidocious/);
});

test('the centre square says BINGO three times, rotated 45°, inside the square', async () => {
  await openPrint();
  const m = await page.eval(measureCells, '.card', 6.5);
  assert.equal(m.centres, 75);
  assert.deepEqual(m.badCentres, []);
});

test('the centre square is inverted: black square, white BINGO, also in print', async () => {
  await openPrint();
  await page.media('print');
  const c = await page.eval(() => [...document.querySelectorAll('.cell.centre')].map(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('.bingo3')).color]));
  await page.media('screen');
  assert.equal(c.length, 75);
  assert.deepEqual([...new Set(c.map(x => x.join(' | ')))], ['rgb(0, 0, 0) | rgb(255, 255, 255)']);
});

test('the cut line is a plain dashed line, with no scissors mark', async () => {
  await openPrint();
  const c = await page.eval(() => { const e = document.querySelector('.cut'); return { dashed: getComputedStyle(e).borderTopStyle, mark: getComputedStyle(e, '::before').content }; });
  assert.deepEqual(c, { dashed: 'dashed', mark: 'none' });
});

test('in a half-screen preview window the sheets shrink to fit, while printing stays at 100%', async () => {
  await openPrint();
  const printed = await page.eval(() => [...document.querySelectorAll('.cell .t')].map(t => t.style.fontSize));
  // The same sheet opened as the app opens it: a screen window at default laptop scaling, half a screen wide.
  await page.media('screen');
  await page.size(716, 690);
  await page.goto(server.url + '/print.html');
  await page.until(() => document.body.dataset.fitted === '1');
  const view = await page.eval(() => { const g = document.querySelector('.pg').getBoundingClientRect(); return { sideways: document.documentElement.scrollWidth > innerWidth, whole: g.left >= 0 && g.right <= innerWidth }; });
  assert.deepEqual(view, { sideways: false, whole: true });
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.cell .t')].map(t => t.style.fontSize)), printed, 'titles fitted the same as for print');
  await page.media('print');
  const sheet = await page.eval(() => { const g = document.querySelector('.pg').getBoundingClientRect(); return Math.round(g.width * 25.4 / 96); });
  assert.equal(sheet, 210, 'printed sheet is 210 mm wide');
  const m = await page.eval(measureCells, '.card', 6.5);
  assert.deepEqual(m.overflow, []);
});

test('each sheet is a hair under A4 and its two halves are fixed, so Safari keeps one sheet per page with cards centred', async () => {
  await openPrint();
  const r = await page.eval(() => {
    const mm = px => px * 25.4 / 96, g = document.querySelector('.pg').getBoundingClientRect();
    const halves = [...document.querySelector('.pg').querySelectorAll('.slot')].map(s => { const b = s.getBoundingClientRect(), c = s.querySelector('.card').getBoundingClientRect(); return { h: Math.round(mm(b.height) * 10) / 10, gap: Math.abs((c.top - b.top) - (b.bottom - c.bottom)) < 1, pos: getComputedStyle(s).position }; });
    return { sheet: mm(g.height) < 297 && mm(g.height) >= 296, halves };
  });
  assert.equal(r.sheet, true);
  for (const h of r.halves) { assert.equal(h.pos, 'absolute'); assert.equal(h.gap, true, 'card centred top to bottom'); }
});

test('squares are square', async () => {
  await openPrint({}, [0]);
  const r = await page.eval(() => [...document.querySelectorAll('.cell')].map(c => c.getBoundingClientRect()).map(b => Math.abs(b.width - b.height)));
  assert.ok(Math.max(...r) < 0.6);
});

test('an odd number of cards leaves the last half sheet empty, not broken', async () => {
  await openPrint({ cardsPerRound: 23 }, [0]);
  const r = await page.eval(() => ({ sheets: document.querySelectorAll('.pg').length, cards: document.querySelectorAll('.card').length }));
  assert.deepEqual(r, { sheets: 12, cards: 23 });
});

test('the host sheet lists every song of the round in play order', async () => {
  await openPrint({}, [1]);
  const r = await page.eval(async songsText => {
    const C = await import('/src/core.js');
    const s = C.newGame({ songsText, seed: 'print-test' });
    const want = C.orderFor(s, 1).map(i => C.derive(s).songs[i].title);
    const got = [...document.querySelectorAll('.host li')].map(li => li.childNodes[1].textContent.trim());
    return { want, got };
  }, songsText);
  assert.deepEqual(r.got, r.want);
});

test('the print page has no script errors', async () => {
  await openPrint();
  assert.deepEqual(page.errors, []);
});
