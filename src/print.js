// Card rendering shared by the on-screen preview and the printed A4 sheets.
import { derive, cardsFor, orderFor, CENTER } from './core.js?v=dev';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const roundName = r => `Round ${r + 1}`;

// One card. marks: optional Set of song indices to show as played.
export function cardHTML(card, songs, { round, number, marks, won } = {}) {
  const cells = card.map((song, i) => {
    if (i === CENTER) return '<div class="cell centre"><div class="bingo3"><span>BINGO</span><span>BINGO</span><span>BINGO</span></div></div>';
    const cls = ['cell'];
    if (marks?.has(song)) cls.push('hit');
    if (won?.has(i)) cls.push('won');
    return `<div class="${cls.join(' ')}"><span class="t">${esc(songs[song]?.label)}</span></div>`;
  }).join('');
  return `<div class="card"><div class="ctop"><b>Bingo</b><span>Round ${round} · No. ${number}</span></div><div class="grid">${cells}</div></div>`;
}

// Shrinks the text of any square that does not fit. Words are never split, except a single word
// too long for the square even at the smallest size: that one is hyphenated as a last resort.
// Runs in the browser; also embedded in the print file. minPx is the smallest size allowed.
export function fitCells(root, minPx) {
  for (const t of root.querySelectorAll('.cell .t')) {
    t.style.fontSize = t.style.hyphens = t.style.overflowWrap = '';
    const cell = t.parentElement;
    let size = parseFloat(getComputedStyle(t).fontSize);
    const fits = () => t.scrollWidth <= t.clientWidth + 0.5 && t.offsetHeight <= cell.clientHeight - 2;
    while (!fits() && size > minPx) {
      size = Math.max(minPx, size - 0.25);
      t.style.fontSize = size + 'px';
    }
    if (!fits()) t.style.hyphens = 'auto';
    if (!fits()) t.style.overflowWrap = 'anywhere';
  }
}

const PRINT_CSS = `
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;color:#000;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
/* A hair under A4: Safari otherwise pushes each sheet over a page and adds a blank one. Halves are placed
   explicitly so the cards stay centred in every browser. */
.pg{width:210mm;height:296.5mm;position:relative;overflow:hidden;break-after:page;page-break-after:always}
.slot{position:absolute;left:0;right:0;height:50%;display:flex;align-items:center;justify-content:center;padding:8mm;overflow:hidden}
.slot+.slot{top:50%}.slot:first-child{top:0}
.cut{position:absolute;left:0;right:0;top:50%;border-top:.25mm dashed #999}
.card{width:110mm}
.ctop{display:flex;justify-content:space-between;align-items:baseline;border-bottom:.6mm solid #000;padding-bottom:1.5mm;margin-bottom:3mm}
.ctop b{font-size:24pt;font-weight:800;letter-spacing:-.02em;line-height:1}
.ctop span{font-size:10pt;font-weight:700}
.grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-top:.35mm solid #000;border-left:.35mm solid #000}
.cell{aspect-ratio:1;display:flex;align-items:center;justify-content:center;text-align:center;border-right:.35mm solid #000;border-bottom:.35mm solid #000;padding:1mm;overflow:hidden;position:relative}
.cell .t{display:block;width:100%;font-size:10pt;line-height:1.12;font-weight:500;overflow-wrap:normal;hyphens:manual}
.cell.centre{background:#000;color:#fff}
.bingo3{transform:rotate(-45deg);display:flex;flex-direction:column;align-items:center;font-weight:800;font-size:10pt;line-height:1.1;letter-spacing:.06em}
.host{width:210mm;min-height:296.5mm;padding:16mm 18mm;break-after:page;page-break-after:always}
.host .ctop b{font-size:22pt}.meta{font-size:10pt;margin:0 0 6mm;color:#333}
.host ol{columns:2;column-gap:10mm;margin:0;padding-left:8mm;font-size:10pt}
.host li{break-inside:avoid;padding:1.3mm 0;border-bottom:.2mm solid #ccc}
.host em{font-style:normal;color:#555}
.box{display:inline-block;width:3mm;height:3mm;border:.3mm solid #000;margin-right:2mm;vertical-align:-.3mm}
.bar{position:sticky;top:0;background:#fff;border-bottom:.5mm solid #000;padding:10px 16px;font:14px/1.4 "Helvetica Neue",Arial,sans-serif;display:flex;gap:16px;align-items:center;flex-wrap:wrap;z-index:9}
.bar button{font:700 14px "Helvetica Neue",Arial,sans-serif;padding:10px 20px;border:0;background:#000;color:#fff;cursor:pointer}
@media screen{body{background:#e5e5e5}.pg,.host{background:#fff;margin:16px auto}}
@media screen{body{zoom:var(--view,1)}}
@media print{.bar{display:none}}`;

// The whole printable document: cards two per A4 sheet with a cut line, then a host sheet per round.
export function printDocument(state, rounds) {
  const { songs } = derive(state), pages = [];
  for (const r of rounds) {
    const cards = cardsFor(state, r);
    for (let i = 0; i < cards.length; i += 2) {
      const slot = j => (cards[i + j] ? cardHTML(cards[i + j], songs, { round: r + 1, number: i + j + 1 }) : '');
      pages.push(`<section class="pg" data-round="${r + 1}"><div class="slot">${slot(0)}</div><div class="slot">${slot(1)}</div><i class="cut"></i></section>`);
    }
  }
  for (const r of rounds) {
    const items = orderFor(state, r).map(i => songs[i]).map(s => `<li><span class="box"></span>${esc(s.title)}${s.artist ? ` <em>${esc(s.artist)}</em>` : ''}</li>`).join('');
    pages.push(`<section class="host" data-round="${r + 1}"><div class="ctop"><b>Host sheet · ${esc(roundName(r, state.rounds))}</b><span>Game ${esc(state.seed)}</span></div><p class="meta">${state.cardsPerRound} cards · play in this order and tick each song · paper backup if the laptop fails</p><ol>${items}</ol></section>`);
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Music bingo · cards</title><style>${PRINT_CSS}</style></head><body>
<div class="bar"><button onclick="print()">Print</button><span>A4 portrait · scale 100% (Actual size) · margins None · cut along the dashed line</span></div>
${pages.join('\n')}
<script>(${fitCells.toString()})(document, 8 * 96 / 72 * 0.8125); document.body.dataset.fitted = '1';
// On screen only: shrink the preview so whole A4 sheets fit a narrow window. Printing is untouched.
const fitView = () => document.body.style.setProperty('--view', Math.min(1, (innerWidth - 24) / (210 * 96 / 25.4)));
fitView(); addEventListener('resize', fitView);</script>
</body></html>`;
}
