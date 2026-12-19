// Music bingo in the browser: three steps, each drawn from the game state.
//   1 Songs: players, rounds (settings by the heading), the playlist file.
//   2 Prepare: 1 Spotify playlists (copy, paste, confirm), 2 Cards (print, confirm).
//   3 Game: a window of songs moved with ← →, a full list on demand, a card check, the winners.
// One accent colour marks the single next action on each screen. Steps unlock in order.
import * as C from './core.js?v=dev';
import { cardHTML, fitCells, printDocument, esc } from './print.js?v=dev';

const $ = id => document.getElementById(id);
const MIN_PX = 9;
const ERRORS = {
  locked: 'Songs and rounds are fixed because cards are printed or playlists made. Use “Change anyway” first.',
  'fewer-cards-than-players': 'There are more players than printed cards. Use “Change anyway” on 1 Songs and print again.',
};

let state = C.loadFrom(localStorage) ?? C.newGame({ rounds: 2 });

function act(action) {
  const r = C.reduce(state, action);
  if (r.error) return r.error;
  state = r.state;
  C.saveTo(localStorage, state);
  return null;
}
const save = patch => act({ type: 'setup', patch });

const songs = () => C.derive(state).songs;
const rounds = () => [...Array(state.rounds).keys()];
const words = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const listName = r => `Bingo Round ${r + 1}`;

/* ---------- preparation progress, kept per game on this laptop ---------- */

const PREP = 'music-bingo-prep';
// A fresh object each time: callers change the arrays they get.
const PREP0 = () => ({ lists: [], copied: [], opened: false, printed: false });
function prep() {
  try { return { ...PREP0(), ...(JSON.parse(localStorage.getItem(PREP)) || {})[state.seed] }; } catch { return PREP0(); }
}
function setPrep(patch) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(PREP)) || {}; } catch {}
  all[state.seed] = { ...prep(), ...patch };
  try { localStorage.setItem(PREP, JSON.stringify(all)); } catch {}
}
const songsOk = () => !C.derive(state).error && songs().length > 0 && C.roundsFit(songs().length) >= state.rounds;
const prepDone = () => { const p = prep(); return rounds().every(r => p.lists[r]) && p.printed; };
let anyway = false; // "Start anyway": the game opens although preparation isn't ticked off here

/* ================= 1 SONGS ================= */

let cog = false, fileMsg = '', fileName = '';

const plan = () => {
  const per = C.songsNeeded(state.roundMinutes, state.clipSeconds, Math.max(1, state.players), Math.max(1, state.prizes));
  const have = songs().length;
  return { per, total: per * state.rounds, have, fits: C.roundsFit(have) };
};
// Minutes a round lasts when the playlist is split into r rounds.
const minutes = r => {
  const est = C.estimateRound(Math.floor(plan().have / r), Math.max(1, state.players), Math.max(1, state.prizes));
  return est ? Math.max(1, Math.round(est.songs * state.clipSeconds / 60)) : 0;
};

function verdict() {
  const p = plan(), rw = r => words(r, 'round'), from = fileName ? ` from ${esc(fileName)}` : '';
  if (!p.have) return '';
  if (p.fits >= state.rounds) return `<p class="verdict ok" id="verdict"><b>${p.have} songs${from}.</b> Enough for ${rw(state.rounds)} ✓</p>`;
  const alt = p.fits >= 1
    ? ` <button type="button" class="inline-btn" data-rounds="${p.fits}" ${state.locked ? 'disabled' : ''}>Play ${rw(p.fits)} instead (about ${minutes(p.fits)} min each)</button>` : '';
  const add = Math.max(p.total, 40 * state.rounds) - p.have;
  return `<p class="verdict" id="verdict"><b>${p.have} songs${from}</b> is not enough for ${rw(state.rounds)}. Add ${add} songs in Spotify and export again.${alt}</p>`;
}

function Songs() {
  const p = plan(), lock = state.locked;
  return `
    <div class="step"><h2><label for="players">Players</label></h2>
      <input class="mid" id="players" type="number" min="1" max="500" inputmode="numeric" value="${state.players}"></div>
    <div class="step">
      <div class="rounds-head"><h2>Rounds</h2>
        <button type="button" class="chip ${cog ? 'on' : ''}" id="settingsBtn" aria-expanded="${cog}" title="Change these settings"><span>${state.clipSeconds} s per song · ${state.roundMinutes} min rounds · ${words(state.prizes, 'winner')}</span><b class="cogi" aria-hidden="true">⚙</b></button></div>
      ${cog ? `<div class="three cogbox">
        <div><label for="clip">Seconds per song</label><input id="clip" type="number" min="5" max="300" step="5" value="${state.clipSeconds}"></div>
        <div><label for="roundMin">Minutes per round</label><input id="roundMin" type="number" min="3" max="120" value="${state.roundMinutes}"></div>
        <div><label for="prizes">Winners per round</label><input id="prizes" type="number" min="1" max="20" value="${state.prizes}"></div>
      </div>` : ''}
      <div class="big-choices" role="group" aria-label="Rounds">${[1, 2, 3].map(r => `<button type="button" class="big-choice ${state.rounds === r ? 'on' : ''}" data-rounds="${r}" aria-pressed="${state.rounds === r}" ${lock ? 'disabled' : ''}><b>${r}</b><span>${r === 1 ? 'round' : 'rounds'}</span></button>`).join('')}</div>
      <p class="hint" id="needLine">${lock ? 'Fixed while cards are printed: see Playlist below.' : `Each round needs about ${p.per} songs, so ${p.total} in total.`}</p>
    </div>
    <div class="step"><h2>Playlist</h2>
      ${fileMsg ? `<p class="errline" role="alert">${esc(fileMsg)}</p>` : ''}
      ${verdict()}
      ${lock ? `<div class="locknote" id="lockNote"><p><b>Cards are printed and playlists made.</b> To use other songs or rounds, you'll print and make the playlists again.</p><button type="button" id="unlock">Change anyway</button></div>`
      : `<div class="drop-zone ${p.have ? 'has' : ''}" id="dropZone">
        <p class="big-s">${p.have ? 'Changed the playlist? Drop the new file here' : 'Drop your playlist file here'}</p>
        <ol class="steps">
          <li>Open <a href="https://exportify.app" target="_blank" rel="noopener">exportify.app</a> and log in with Spotify.</li>
          <li>Click <b>Export</b> next to your playlist.</li>
          <li>Drop the file here, or <label class="btn inline" for="csvFile">choose it</label></li>
        </ol>
        ${p.have ? '<label class="btn inline" for="csvFile">Choose a new file</label>' : ''}
        <input id="csvFile" type="file" accept=".csv,text/csv" hidden>
      </div>`}
    </div>
    ${p.have ? `<div class="foot"><a class="btn ${songsOk() ? 'acc' : 'pri'}" id="toPrepare" href="#print">Next: Prepare →</a></div>` : ''}
    <p class="gamefile">Moving to another laptop?
      ${p.have ? '<button type="button" class="link" id="saveGame">Download game file</button> ·' : ''}
      <label class="link" for="gameFile">Open a game file</label>
      <input id="gameFile" type="file" accept=".json,application/json" hidden></p>`;
}

async function importFile(file) {
  if (!file) return;
  if (state.locked) { fileMsg = 'Use “Change anyway” first.'; render(); return; }
  const r = C.songsFromExport(await file.text());
  if (r.error || !r.count) { fileMsg = r.error || 'No songs found in that file.'; render(); return; }
  const err = save({ songsText: r.text });
  fileMsg = err ? (ERRORS[err] ?? err) : '';
  if (!err) fileName = file.name;
  render();
}

/* ================= 2 PREPARE ================= */

async function copy(r) {
  const l = C.roundLinks(state, r);
  try {
    await navigator.clipboard.writeText(l.text);
    const copied = prep().copied; copied[r] = true; setPrep({ copied });
    if (!state.locked) act({ type: 'lock' });
  } catch { toast('Copying was blocked by the browser. Try again, or use Chrome.'); }
  render();
}
function print() {
  // A page with its own address (not an empty window), so every browser can print or save it as a PDF.
  const url = URL.createObjectURL(new Blob([printDocument(state, rounds())], { type: 'text/html' }));
  const w = window.open(url, '_blank');
  if (!w) { URL.revokeObjectURL(url); toast('The browser blocked the print window. Allow pop-ups for this page.'); return; }
  setPrep({ opened: true });
  if (!state.locked) act({ type: 'lock' });
  render();
}

function Prepare() {
  const p = prep(), next = rounds().find(r => !p.lists[r]), listsDone = next === undefined;
  const row = r => {
    const l = C.roundLinks(state, r), isNext = r === next;
    if (p.lists[r]) return `<li class="made" data-round="${r}"><span>✓ <b>${listName(r)}</b> · ${l.count} songs</span><button type="button" class="link" data-undone="${r}">undo</button></li>`;
    const btn = !p.copied[r]
      ? `<button type="button" class="${isNext ? 'acc' : ''}" data-copy="${r}">Copy ${l.count} songs</button>`
      : `<button type="button" class="${isNext ? 'acc' : ''}" data-made="${r}">Playlist created</button> <button type="button" class="link" data-copy="${r}">copy again</button>`;
    return `<li class="${isNext ? 'open' : 'later'}" data-round="${r}"><div class="task"><b>${listName(r)}</b><div class="acts">${btn}</div></div>
      ${isNext ? `<ol class="steps how">
        <li>${p.copied[r] ? '✓ Copied.' : `Click <b>Copy ${l.count} songs</b>.`}</li>
        <li>In the Spotify app: <b>+</b> → <b>Create playlist</b>, name it <b>${listName(r)}</b>.</li>
        <li>Click inside the empty playlist and press <b>Cmd+V</b> (Windows: Ctrl+V). It should show ${l.count} songs.</li>
      </ol>${l.missing.length ? `<p class="warn">${words(l.missing.length, 'song')} without a Spotify link will be missing.</p>` : ''}` : ''}</li>`;
  };
  const total = state.cardsPerRound * state.rounds;
  return `
    <section class="pstep"><h2>1 · Spotify playlists</h2>
      <ol class="plist">${rounds().map(row).join('')}</ol></section>
    <section class="pstep ${listsDone ? '' : 'later'}"><h2>2 · Cards</h2>
      ${p.printed ? `<p class="made-line">✓ ${words(total, 'card')} printed <button type="button" class="link" data-unprinted>undo</button></p>`
      : `<p>${words(total, 'card')}, ${state.cardsPerRound} per round.</p>
        ${p.opened ? `<button type="button" class="${listsDone ? 'acc' : ''}" data-printed>Cards printed</button> <button type="button" class="link" data-print>print again</button>`
          : `<button type="button" class="${listsDone ? 'acc' : ''}" data-print>Print cards</button>`}
        <p class="hint">Print on A4 at 100% with no margins. Cut each sheet once along the dashed line.</p>`}
    </section>
    ${prepDone() ? '<div class="foot"><a class="btn acc" id="toGame" href="#host">Start the game →</a></div>' : ''}`;
}

/* ================= 3 GAME ================= */

let checking = '', showAll = false;
const entries = () => state.play[state.current].played;
const song = i => songs()[i];

// Moves to song number k of the round: forward by "next", back by "back".
function jump(k) {
  for (let guard = 500; entries().length < k && guard--;) if (act({ type: 'next' })) break;
  for (let guard = 500; entries().length > k && guard--;) if (act({ type: 'back' })) break;
}

function Game() {
  if (!prepDone() && !anyway) {
    const p = prep(), open = rounds().filter(r => !p.lists[r]).map(r => `“${listName(r)}”`);
    const todo = [...(open.length ? [`make the playlist${open.length > 1 ? 's' : ''} ${open.join(' and ')}`] : []), ...(p.printed ? [] : ['print the cards'])];
    return `<div class="gate"><h2 class="q">Not ready yet</h2><p class="lead-p">First ${todo.join(', and ')}.</p>
      <a class="btn acc" href="#print">Go to 2 Prepare</a><p class="hint"><button type="button" class="link" id="startAnyway">Start anyway</button>, if that's done elsewhere.</p></div>`;
  }
  const x = C.status(state), at = entries().length, list = x.order, n0 = state.current + 1;
  const valid = x.winners.filter(w => w.valid), more = state.current < state.rounds - 1;
  const head = `<div class="ghead"><h2 id="roundTitle">Round ${n0} <span>of ${state.rounds}</span></h2><span class="gsync">Spotify: <b>${listName(state.current)}</b></span></div>`;
  if (at === 0) {
    return `${head}<div class="startbox"><h2 class="q">Before Round ${n0}</h2>
      <ol class="steps big-steps">
        <li>Hand out the Round ${n0} cards, one per player.</li>
        <li>In Spotify, open <b>${listName(state.current)}</b> and turn <b>shuffle off</b>.</li>
        <li>Play its first song.</li>
      </ol>
      <button type="button" class="acc xl" id="startBtn">First song is playing →</button></div>`;
  }
  const skipped = new Set(entries().filter(e => e.skipped).map(e => e.song));
  const rowOf = (i, n, full) => {
    const now = n === at, done = n < at, sk = skipped.has(i);
    const label = now ? (sk ? 'Didn’t play' : 'Now playing') : done ? (sk ? 'Didn’t play' : 'Played') : '';
    const st = full && n <= at ? `<button type="button" class="mini" data-mark="${n}" title="Mark as ${sk ? 'played' : 'not played'}">${label}</button>` : label;
    return `<li class="${now ? 'now' : ''} ${done ? 'done' : ''} ${sk ? 'skip' : ''}" data-jump="${n}">
      <span class="n">${n}</span><span class="tt"><b>${esc(song(i).title)}</b><small>${esc(song(i).artist)}</small></span><span class="st">${st}</span></li>`;
  };
  const from = Math.max(0, at - 4), to = Math.min(list.length, at + 3); // 3 songs before and after
  const songsPart = showAll
    ? `<div class="allbox">
        <div class="allhead"><b>All songs of Round ${n0}</b><button type="button" class="pri" id="backToNow">Back to now</button></div>
        <ol class="window all" id="allSongs">${list.map((i, k) => rowOf(i, k + 1, true)).join('')}</ol>
        <p class="hint">Click a song to go there. Click “Played” to mark one that didn't play.</p></div>`
    : `<ol class="window" id="songWindow">${list.slice(from, to).map((i, k) => rowOf(i, from + k + 1, false)).join('')}</ol>
      <p class="allink"><button type="button" class="link" id="allLink">Show all ${list.length} songs</button></p>`;
  return `${head}
    ${x.ended ? `<div class="ended" id="ended"><p><b>Round ${n0} is over.</b> Winners: card ${valid.map(w => w.card).join(', ')}.</p>${more ? `<button type="button" class="inv" id="nextRound">Go to Round ${n0 + 1} →</button>` : '<p>That was the last round. Thanks for playing!</p>'}</div>` : ''}
    ${songsPart}
    <div class="arrows">
      <button type="button" class="arrow" id="backBtn" aria-label="Back one song">←</button>
      <button type="button" class="arrow pri" id="nextBtn" ${x.upNext === null ? 'disabled' : ''}>→ <small>Next song</small></button>
      <button type="button" id="skipBtn">${entries().at(-1)?.skipped ? 'It did play' : 'Didn’t play'}</button>
    </div>
    <p class="hint">Each song: <kbd>⏭</kbd> on the keyboard for Spotify, then <kbd>→</kbd> here.</p>
    <section class="bingo-sec">
      <h2>Bingo</h2>
      <div class="wins" id="wins">${[...Array(state.prizes)].map((_, i) => `<span class="${valid[i] ? 'got' : ''}">${valid[i] ? `Card ${valid[i].card}` : `Winner ${i + 1}`}</span>`).join('')}</div>
      <label for="checkNo">Bingo called? Pause Spotify, then enter the card number</label>
      <div class="checkrow"><input id="checkNo" class="mid" type="number" min="1" inputmode="numeric" placeholder="Card no." value="${esc(checking)}">
        ${checking ? '<button type="button" class="link" id="closeCheck">Back to the songs</button>' : ''}</div>
      <div id="checkOut">${checkResult(x)}</div>
      ${x.winners.length ? `<p class="hint">Wrong winner? ${x.winners.map(w => `<button type="button" class="link" data-unconfirm="${w.card}">remove card ${w.card}</button>`).join(', ')}</p>` : ''}
    </section>
    ${more && !x.ended ? `<p class="hint far"><button type="button" class="link" data-round="${state.current + 1}">Skip to Round ${n0 + 1}</button> (only if this round has to stop early)</p>` : ''}`;
}

// The checked card with played songs marked, its line in the accent, and Confirm winner.
function checkResult(x) {
  const n = parseInt(checking, 10);
  if (!n) return '';
  const card = C.cardsFor(state, state.current)[n - 1];
  if (!card) return `<p class="verdict">There is no card ${n}: ${state.cardsPerRound} were printed.</p>`;
  const played = new Set(x.played), res = C.lineResult(card, played);
  const won = new Set(C.LINES.filter(l => l.every(i => card[i] === null || played.has(card[i]))).flat());
  const already = x.winners.some(w => w.card === n);
  const say = already ? `Card ${n} has already won.` : res.lines ? `Card ${n} has a line ✓` : `Card ${n}: no line yet. Keep playing.`;
  return `<div class="verdict ${res.lines ? 'ok' : ''}"><b>${say}</b>
    ${res.lines && !already && !x.ended ? `<button type="button" class="acc" id="confirmBtn" data-confirm="${n}">Confirm winner</button>` : ''}</div>
    <div class="checkcard">${cardHTML(card, songs(), { round: state.current + 1, number: n, marks: played, won })}</div>`;
}

/* ================= render and routing ================= */

const VIEWS = ['setup', 'print', 'host'];
const view = () => VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'setup';

let toastTimer;
/* Game file: the game plus the preparation progress, to carry it to another laptop. */
function saveGameFile() {
  const data = { ...JSON.parse(C.serialize(state)), prep: prep() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `music-bingo-game-${state.seed}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function openGameFile(file) {
  if (!file) return;
  const text = await file.text(), r = C.restore(text);
  if (!r.ok) { toast(r.error); return; }
  // Never replace a game in progress without asking.
  if (songs().length && !confirm('Replace the game on this laptop, and its progress, with the one in this file?')) return;
  let p = {};
  try { p = JSON.parse(text).prep || {}; } catch {}
  const bools = a => Array.isArray(a) ? a.map(x => x === true) : [];
  state = r.state; C.saveTo(localStorage, state);
  setPrep({ lists: bools(p.lists), copied: bools(p.copied), opened: p.opened === true, printed: p.printed === true });
  anyway = false;
  render();
  toast(`Game opened: ${songs().length} songs.`);
}
function toast(text) {
  let t = $('toast');
  if (!t) { t = document.createElement('p'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
}

function render() {
  const v = view(), ok = songsOk();
  for (const id of VIEWS) $(id).classList.toggle('on', id === v);
  for (const a of $('nav').querySelectorAll('a')) {
    if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('navSetup').classList.toggle('done', ok);
  $('navPrint').classList.toggle('done', ok && prepDone());
  $('navPrint').classList.toggle('shut', !ok);
  $('navHost').classList.toggle('shut', !ok || (!prepDone() && !anyway));
  const html = v === 'setup' ? Songs()
    : !ok ? `<div class="gate"><h2 class="q">Not ready yet</h2><p class="lead-p">First choose a playlist with enough songs for your rounds.</p><a class="btn acc" href="#setup">Go to 1 Songs</a></div>`
    : v === 'print' ? Prepare() : Game();
  const box = $(v), focus = document.activeElement?.id;
  box.innerHTML = html;
  for (const el of box.querySelectorAll('.checkcard')) fitCells(el, MIN_PX);
  const nowRow = box.querySelector('#allSongs .now');
  if (nowRow) nowRow.parentElement.scrollTop = nowRow.offsetTop - nowRow.parentElement.offsetTop - 120;
  // Keep typing in the card box while it redraws.
  if (focus === 'checkNo' && $('checkNo')) { const i = $('checkNo'); i.focus(); const n = i.value.length; try { i.type = 'text'; i.setSelectionRange(n, n); i.type = 'number'; } catch {} }
}

/* ================= events ================= */

document.addEventListener('click', e => {
  const t = e.target.closest('button, [data-jump]');
  if (!t || !t.closest('main')) return;
  const d = t.dataset, id = t.id;
  // Songs
  if (d.rounds) { const err = save({ rounds: +d.rounds }); if (err) toast(ERRORS[err] ?? err); }
  if (id === 'settingsBtn') cog = !cog;
  if (id === 'saveGame') { saveGameFile(); return; }
  if (id === 'unlock') { act({ type: 'unlock' }); setPrep(PREP0()); anyway = false; }
  // Prepare
  if (d.copy) { copy(+d.copy); return; }
  if (d.made) { const lists = prep().lists; lists[+d.made] = true; setPrep({ lists }); }
  if (d.undone) { const p = prep(); p.lists[+d.undone] = false; p.copied[+d.undone] = false; setPrep({ lists: p.lists, copied: p.copied }); }
  if ('print' in d) { print(); return; }
  if ('printed' in d) setPrep({ printed: true });
  if ('unprinted' in d) setPrep({ printed: false, opened: false });
  // Game
  if (id === 'startAnyway') anyway = true;
  if (id === 'startBtn' || id === 'nextBtn') act({ type: 'next' });
  if (id === 'backBtn') act({ type: 'back' });
  if (id === 'skipBtn') {
    const last = entries().at(-1);
    if (last) act({ type: 'mark', step: entries().length, skipped: !last.skipped });
  }
  if (id === 'allLink') showAll = true;
  if (id === 'backToNow') showAll = false;
  if (d.mark) { act({ type: 'mark', step: +d.mark, skipped: !entries()[+d.mark - 1]?.skipped }); render(); return; }
  if (d.jump && !t.matches('button')) { jump(+d.jump); showAll = false; }
  if (d.confirm) { act({ type: 'confirm', card: +d.confirm }); checking = ''; scrollTo(0, 0); }
  if (id === 'closeCheck') { checking = ''; scrollTo(0, 0); }
  if (d.unconfirm) act({ type: 'unconfirm', card: +d.unconfirm });
  if (id === 'nextRound' || d.round) { act({ type: 'round', index: id === 'nextRound' ? state.current + 1 : +d.round }); checking = ''; showAll = false; scrollTo(0, 0); }
  render();
});

document.addEventListener('change', e => {
  const t = e.target, v = Number(t.value);
  if (t.id === 'csvFile') { importFile(t.files[0]); t.value = ''; return; }
  if (t.id === 'gameFile') { openGameFile(t.files[0]); t.value = ''; return; }
  let err = null;
  // Cards follow the players (3 spares) until the cards are printed.
  if (t.id === 'players') err = save(state.locked ? { players: v } : { players: v, cardsPerRound: Math.max(1, Math.round(v) || 1) + 3 });
  if (t.id === 'clip') err = save({ clipSeconds: v });
  if (t.id === 'roundMin') err = save({ roundMinutes: v });
  if (t.id === 'prizes') err = save({ prizes: v });
  if (err) toast(ERRORS[err] ?? err);
  if (['players', 'clip', 'roundMin', 'prizes'].includes(t.id)) render();
});

document.addEventListener('input', e => {
  if (e.target.id !== 'checkNo') return;
  const was = checking;
  checking = e.target.value;
  render();
  // Bring the Bingo section up under the tabs, so the card and Confirm winner are in view.
  if (!was && checking) document.querySelector('.bingo-sec')?.scrollIntoView({ block: 'start' });
});

// The whole Songs step accepts a dropped file.
document.addEventListener('dragover', e => { if (view() === 'setup') { e.preventDefault(); $('dropZone')?.classList.add('drop'); } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('dropZone')?.classList.remove('drop'); });
document.addEventListener('drop', e => { if (view() === 'setup') { e.preventDefault(); importFile(e.dataTransfer.files[0]); } });

// ← → move between songs. Space does nothing: the ⏭ media key is for Spotify.
document.addEventListener('keydown', e => {
  if (view() !== 'host' || e.target.closest?.('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!songsOk() || (!prepDone() && !anyway)) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    act({ type: e.key === 'ArrowLeft' ? 'back' : 'next' });
    render();
  }
});

addEventListener('hashchange', () => { fileMsg = ''; render(); scrollTo(0, 0); });
// Another tab of this page changed the game: show it.
addEventListener('storage', e => { if (e.key === 'music-bingo' || e.key === PREP) { state = C.loadFrom(localStorage) ?? state; render(); } });

render();
document.fonts?.ready.then(render);
