import * as C from './core.js?v=dev';
import { cardHTML, fitCells, printDocument, roundName, esc } from './print.js?v=dev';

const $ = id => document.getElementById(id);
const MIN_PX = 9;

const ERRORS = {
  locked: 'Songs and rounds are fixed because cards are printed or playlists made. To change them, use “Change anyway” on the Songs page, then print and make the playlists again.',
  'fewer-cards-than-players': 'Cards per round must be at least the number of players.',
  'no-line': 'That card has no line with the songs played so far.',
  'no-such-card': 'There is no card with that number.',
  already: 'That card has already won this round.',
  'round-finished': 'Every song of this round has been played.',
  'nothing-to-undo': 'Nothing to undo in this round.',
  'nothing-to-skip': 'Nothing is playing.',
  'already-played': 'That song has already been played this round.',
  'not-in-round': 'That song is not in this round.',
};

let state = C.loadFrom(localStorage) ?? C.newGame();
let started = 0; // when the current song started (ms), for the countdown

/* ---------- helpers ---------- */

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4500);
}

function commit(action) {
  const r = C.reduce(state, action);
  if (r.error) { toast(ERRORS[r.error] ?? r.error); return false; }
  state = r.state;
  if (!C.saveTo(localStorage, state)) toast('This browser is not saving progress. Save a backup on the Prepare page.');
  render();
  return true;
}

// Asks for a second click within 3 s before doing something hard to undo.
function twice(btn, label, fn) {
  if (btn.dataset.sure) { delete btn.dataset.sure; btn.textContent = btn.dataset.text; fn(); return; }
  btn.dataset.text = btn.textContent; btn.dataset.sure = '1'; btn.textContent = label;
  setTimeout(() => { if (btn.dataset.sure) { delete btn.dataset.sure; btn.textContent = btn.dataset.text; } }, 3000);
}

const songs = () => C.derive(state).songs;
const roundLabel = r => roundName(r, state.rounds);
const playlistTitle = r => `Bingo Round ${r + 1}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Preparation checklist, kept per game code on this laptop.
const PREP_KEY = 'music-bingo-prep';
function prep() {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(PREP_KEY)) || {}; } catch {}
  return { lists: [], copied: [], printed: false, exported: false, ...(all[state.seed] || {}) };
}
function setPrep(patch) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(PREP_KEY)) || {}; } catch {}
  all[state.seed] = { ...prep(), ...patch };
  try { localStorage.setItem(PREP_KEY, JSON.stringify(all)); } catch {}
}

/* ---------- routing ---------- */

const VIEWS = ['setup', 'print', 'host'];
function view() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : (state.locked ? 'host' : 'setup');
  for (const id of VIEWS) $(id).classList.toggle('on', id === v);
  document.body.dataset.view = v;
  for (const a of $('nav').querySelectorAll('a')) {
    if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  return v;
}

function renderNav() {
  const d = C.derive(state), p = prep();
  const songsOk = !d.error && d.songs.length > 0;
  const prepOk = songsOk && [...Array(state.rounds)].every((_, r) => p.lists[r]) && p.printed;
  $('navSetup').classList.toggle('done', songsOk);
  $('navPrint').classList.toggle('done', prepOk);
}

/* ---------- 1 songs ---------- */

const ROUND_OPTIONS = [[1, '1 round'], [2, '2 rounds'], [3, '2 + backup'], [4, '3 + backup']];

function renderSetup() {
  const d = C.derive(state);
  const lock = state.locked;
  $('lockNote').hidden = !lock;
  for (const id of ['songs', 'csvFile']) $(id).disabled = lock;
  $('intro').hidden = d.songs.length > 0;
  $('fileBox').hidden = lock;
  $('fileBox').classList.toggle('has', d.songs.length > 0);
  $('dropTitle').textContent = d.songs.length ? 'Playlist changed? Export it again and drop the new file here' : 'Get the songs from your Spotify playlist';
  if (document.activeElement !== $('songs')) $('songs').value = state.songsText;
  $('cardsNote').textContent = `${state.cardsPerRound} cards per round are printed: one per player plus spares for late arrivals. A round ends when ${plural(state.prizes, 'player')} ${state.prizes === 1 ? 'has' : 'have'} a line.`;
  for (const [id, key] of [['prizes', 'prizes'], ['players', 'players'], ['clip', 'clipSeconds'], ['roundMin', 'roundMinutes']]) {
    if (document.activeElement !== $(id)) $(id).value = state[key];
  }

  // Summary of the song list.
  const linked = d.songs.filter(s => s.uri).length;
  $('summary').hidden = !d.songs.length;
  $('summary').innerHTML = [
    [d.songs.length, 'songs'],
    [d.songs.length ? `${Math.round(100 * linked / d.songs.length)}%` : '–', 'linked to Spotify'],
    [state.cardsPerRound * state.rounds, 'cards to print'],
  ].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');

  const reasons = { duplicate: p => `duplicate of line ${p.of}, left out`, 'no-title': () => 'no title, left out', 'bad-link': () => 'Spotify link not understood, kept without it' };
  const smallest = d.pools.length ? Math.min(...d.pools.map(p => p.length)) : 0;
  const unlinked = d.songs.length - linked;
  $('problems').innerHTML = [
    ...(d.error && d.songs.length ? [`<li><b>${esc(d.error)}</b> Choose fewer rounds or add songs.</li>`] : []),
    ...(!d.error && smallest < 40 ? [`<li><b>Only ${smallest} songs per round:</b> cards share most songs, so several players often win at once. Choose fewer rounds or add songs (about 50 per round is best).</li>`] : []),
    ...(unlinked && d.songs.length ? [`<li><b>${plural(unlinked, 'song')} without a Spotify link</b> can't go into the Spotify playlists. Import an Exportify file to get links.</li>`] : []),
    ...d.problems.map(p => `<li>Line ${p.line}: ${esc(p.text)} · ${reasons[p.reason](p)}</li>`),
  ].join('');

  // Planner: songs needed for the wanted round length, then one choice per number of rounds.
  const n = d.songs.length, players = Math.max(1, state.players), prizes = Math.max(1, state.prizes);
  const per = C.songsNeeded(state.roundMinutes, state.clipSeconds, players, prizes);
  const total = per * state.rounds, label = ROUND_OPTIONS.find(o => o[0] === state.rounds)?.[1] ?? `${state.rounds} rounds`;
  $('need').innerHTML = `Needed: about <b>${per} songs per round</b>, so <b>${total}</b> for ${esc(label)}.` +
    (n ? ` You have ${n}${n < total ? ` (<b>${total - n} short</b>: add songs, or pick the suggested option below)` : ' ✓'}.` : '');

  const { opts, best } = roundOptions(n);
  $('roundsPick').innerHTML = opts.map(o => {
    const detail = !n ? 'Import songs first'
      : !o.est ? `${o.few} songs per round: too few for a card`
      : `${o.few === o.most ? o.few : `${o.few}–${o.most}`} songs each · about ${o.minutes} min a round`;
    return `<label class="choice ${o.est ? '' : 'bad'}"><input type="radio" name="rounds" value="${o.rounds}" ${o.rounds === state.rounds ? 'checked' : ''} ${lock || !o.est ? 'disabled' : ''}>
      <span><b>${o.label}</b>${n && o.rounds === best ? ' <em>suggested</em>' : ''}<small>${detail}</small></span></label>`;
  }).join('');
}

// One choice per number of rounds, with songs per round and minutes per round.
// Suggested: the option whose rounds come closest to the wanted length (more rounds on a tie).
function roundOptions(n) {
  const players = Math.max(1, state.players), prizes = Math.max(1, state.prizes);
  const opts = ROUND_OPTIONS.map(([rounds, label]) => {
    const few = Math.floor(n / rounds), most = Math.ceil(n / rounds);
    const est = C.estimateRound(few, players, prizes);
    return { rounds, label, few, most, est, minutes: est ? Math.max(1, Math.round(est.songs * state.clipSeconds / 60)) : 0 };
  });
  const best = opts.filter(o => o.est).reduce((b, o) => !b || Math.abs(o.minutes - state.roundMinutes) <= Math.abs(b.minutes - state.roundMinutes) ? o : b, null)?.rounds;
  return { opts, best };
}

const setupFields = { songs: 'songsText', prizes: 'prizes', players: 'players', clip: 'clipSeconds', roundMin: 'roundMinutes' };
for (const [id, key] of Object.entries(setupFields)) {
  $(id).addEventListener(id === 'songs' ? 'input' : 'change', e => {
    const v = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
    const patch = { [key]: v };
    // Cards follow the players (3 spares) until the cards are printed.
    if (key === 'players' && !state.locked) patch.cardsPerRound = Math.max(1, Math.round(v) || 1) + 3;
    if (!commit({ type: 'setup', patch })) renderSetup();
  });
}
$('roundsPick').addEventListener('change', e => {
  if (e.target.name === 'rounds' && !commit({ type: 'setup', patch: { rounds: Number(e.target.value) } })) renderSetup();
});
$('songs').addEventListener('blur', renderSetup);
$('unlock').addEventListener('click', e => twice(e.target, 'Click again: you will need to print and make the playlists again', () => commit({ type: 'unlock' })));

async function importFile(file) {
  if (!file) return;
  if (state.locked) { toast(ERRORS.locked); return; }
  const r = C.songsFromExport(await file.text());
  if (r.error) { toast(r.error); return; }
  if (!r.count) { toast('No songs found in that file.'); return; }
  commit({ type: 'setup', patch: { songsText: r.text } });
  const { best } = roundOptions(C.derive(state).songs.length);
  if (best && best !== state.rounds) commit({ type: 'setup', patch: { rounds: best } });
  toast(`Imported ${r.count} songs${r.skipped.length ? ` (${r.skipped.length} rows skipped: podcasts, local files or empty)` : ''}.`);
}
$('csvFile').addEventListener('change', e => { importFile(e.target.files[0]); e.target.value = ''; });
// The whole Songs page accepts a dropped file.
const setupView = $('setup');
setupView.addEventListener('dragover', e => { e.preventDefault(); $('fileBox').classList.add('drop'); });
setupView.addEventListener('dragleave', e => { if (!setupView.contains(e.relatedTarget)) $('fileBox').classList.remove('drop'); });
setupView.addEventListener('drop', e => { e.preventDefault(); $('fileBox').classList.remove('drop'); importFile(e.dataTransfer.files[0]); });

/* ---------- 2 prepare ---------- */

function renderPrint() {
  const d = C.derive(state), p = prep();
  if (d.error || !d.songs.length) {
    $('prepProgress').innerHTML = `<b>Songs first:</b> ${esc(d.error || 'import the playlist on the Songs page.')}`;
    for (const id of ['links', 'previews', 'printRounds']) $(id).innerHTML = '';
    $('printBtn').disabled = true;
    for (const id of ['tagLists', 'tagPrint', 'tagMove']) $(id).textContent = '';
    return;
  }
  $('printBtn').disabled = false;
  const rounds = [...Array(state.rounds).keys()];
  const listsDone = rounds.filter(r => p.lists[r]).length;
  const done = [listsDone === rounds.length, p.printed].filter(Boolean).length;
  $('prepProgress').innerHTML = `<b>${done === 2 ? 'Ready to host ✓' : `${done} of 2 done.`}</b> ${plural(state.rounds, 'round')} · ${plural(state.cardsPerRound, 'card')} per round`;
  const tag = (id, ok, text) => { $(id).textContent = ok ? 'Done ✓' : text; $(id).classList.toggle('ok', ok); };
  tag('tagLists', listsDone === rounds.length, `${listsDone} of ${rounds.length}`);
  tag('tagPrint', p.printed, 'To do');
  tag('tagMove', p.exported, 'Optional'); if (p.exported) $('tagMove').textContent = 'Saved ✓';

  $('links').innerHTML = rounds.map(r => {
    const l = C.roundLinks(state, r);
    const warn = l.missing.length ? `<em>${plural(l.missing.length, 'song')} without a Spotify link won't be in the playlist</em>` : '';
    return `<div class="linkrow ${p.lists[r] ? 'is-done' : ''}">
      <div><b>${esc(playlistTitle(r))}</b><span>${l.count} songs${r === state.rounds - 1 && state.rounds > 2 ? ' · backup' : ''}</span>${warn}</div>
      <button type="button" data-copy="${r}">${p.copied[r] ? 'Copied ✓' : 'Copy'}</button>
      <label class="tick"><input type="checkbox" data-done="${r}" ${p.lists[r] ? 'checked' : ''}> In Spotify</label>
    </div>`;
  }).join('');

  const boxes = $('printRounds');
  const checked = new Set([...boxes.querySelectorAll('input:checked')].map(i => +i.value));
  boxes.innerHTML = rounds.map(r =>
    `<label><input type="checkbox" value="${r}" ${checked.size ? (checked.has(r) ? 'checked' : '') : 'checked'}> ${esc(roundLabel(r))}</label>`).join('');

  $('previews').innerHTML = rounds.map(r => cardHTML(C.cardsFor(state, r)[0], d.songs, { round: r + 1, number: 1 })).join('');
  fitCells($('previews'), MIN_PX);
}

$('links').addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  const r = +b.dataset.copy, l = C.roundLinks(state, r);
  try {
    await navigator.clipboard.writeText(l.text);
    const copied = prep().copied; copied[r] = true; setPrep({ copied });
    toast(`${l.count} songs copied. In Spotify, paste them into the playlist “${playlistTitle(r)}”.`);
    if (!state.locked) commit({ type: 'lock' }); else render();
  } catch { toast('Copying was blocked by the browser. Try again, or use Chrome.'); }
});
$('links').addEventListener('change', e => {
  const c = e.target.closest('[data-done]');
  if (!c) return;
  const lists = prep().lists; lists[+c.dataset.done] = c.checked; setPrep({ lists });
  render();
});

$('printBtn').addEventListener('click', () => {
  const rounds = [...$('printRounds').querySelectorAll('input:checked')].map(i => +i.value);
  if (!rounds.length) { toast('Choose at least one round to print.'); return; }
  const w = window.open('', '_blank');
  if (!w) { toast('Your browser blocked the print window. Allow pop-ups for this page.'); return; }
  w.document.write(printDocument(state, rounds));
  w.document.close();
  setPrep({ printed: true });
  if (!state.locked) commit({ type: 'lock' }); else render();
});

$('exportBtn').addEventListener('click', () => {
  if (!state.locked && !C.derive(state).error) commit({ type: 'lock' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([C.serialize(state)], { type: 'application/json' }));
  a.download = `music-bingo-${state.seed}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  setPrep({ exported: true });
  render();
});

$('importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const r = C.restore(await file.text());
  if (!r.ok) { toast(r.error); return; }
  state = r.state;
  C.saveTo(localStorage, state);
  toast(`Backup loaded. Open “${playlistTitle(state.current)}” in Spotify.`);
  location.hash = '#host';
  render();
});

/* ---------- 3 host ---------- */

const songText = i => songs()[i] ? `${songs()[i].title}${songs()[i].artist ? ' · ' + songs()[i].artist : ''}` : '';

function renderHost() {
  const d = C.derive(state);
  $('roundTabs').innerHTML = [...Array(state.rounds)].map((_, r) =>
    `<button type="button" role="tab" data-r="${r}" aria-selected="${r === state.current}">${esc(roundLabel(r).replace(' (backup)', ''))}${r === state.rounds - 1 && state.rounds > 2 ? ' <small>backup</small>' : ''}</button>`).join('');
  if (d.error || !d.songs.length) {
    $('nowTitle').textContent = 'Set up songs first';
    $('nowArtist').innerHTML = '<a href="#setup">Go to Songs</a>';
    for (const id of ['nextBtn', 'backBtn', 'skipBtn']) $(id).disabled = true;
    return;
  }
  const st = C.status(state), list = songs();
  const now = st.now !== null ? list[st.now] : null;
  const pos = i => st.order.indexOf(i) + 1;
  const entries = state.play[state.current].played;
  const songNo = step => entries[step - 1] ? pos(entries[step - 1].song) : step;
  $('posNo').textContent = now ? pos(st.now) : '–';
  $('posOf').textContent = `of ${st.order.length}`;
  $('playlistName').innerHTML = `Spotify: <b>${esc(playlistTitle(state.current))}</b> · shuffle off`;
  $('nowTitle').textContent = now ? now.title : entries.length ? '—' : 'Press Next to start';
  $('nowArtist').textContent = now ? now.artist : entries.length ? 'Skipped. Press Next for the following song.' : `Start “${playlistTitle(state.current)}” in Spotify at the same time.`;
  $('upNext').innerHTML = st.upNext !== null ? `<b>#${pos(st.upNext)}</b> <span class="t">${esc(list[st.upNext].title)}</span>${list[st.upNext].artist ? ` <span>· ${esc(list[st.upNext].artist)}</span>` : ''}` : 'End of this round';
  $('nextBtn').disabled = st.upNext === null;
  $('backBtn').disabled = !entries.length;
  $('skipBtn').disabled = st.now === null;
  const used = new Set([...st.played]);
  $('pickList').innerHTML = st.order.filter(i => !used.has(i)).map(i => `<option value="${esc(songText(i))}">`).join('');
  $('playedList').innerHTML = entries.map(e => `<li class="${e.skipped ? 'skip' : ''}">#${pos(e.song)} ${esc(songText(e.song))}</li>`).join('');

  const valid = st.winners.filter(w => w.valid).length;
  $('winCount').textContent = `${valid} / ${st.needed}`;
  const hasNext = state.current < state.rounds - 1;
  $('ended').hidden = !st.ended;
  $('endedText').innerHTML = st.ended ? `<b>Round over</b> · winners: card ${st.winners.filter(w => w.valid).map(w => w.card).join(', ')}${st.alsoWin.length ? `, and card ${st.alsoWin.join(', ')} on the same song` : ''}.${hasNext ? ` Next: <b>${esc(playlistTitle(state.current + 1))}</b> in Spotify, and hand out the ${esc(roundLabel(state.current + 1).replace(' (backup)', ''))} cards.` : ''}` : '';
  $('nextRound').hidden = !hasNext;
  $('nextBtn').classList.toggle('pri', !st.ended);
  $('nextRound').textContent = hasNext ? `Start ${roundLabel(state.current + 1).replace(' (backup)', '')} →` : '';

  $('winners').innerHTML = st.winners.length ? st.winners.map((w, i) => `<div class="item win ${w.valid ? '' : 'bad'}"><div><b>${i + 1}. Card ${w.card}</b> <span>${w.valid ? `line on song #${songNo(w.step)}` : 'no longer has a line (undone)'}</span></div><button type="button" data-unconfirm="${w.card}">Remove</button></div>`).join('') : '';
  const won = new Set(st.winners.map(w => w.card));
  const open = st.lines.filter(l => !won.has(l.card)).sort((a, b) => b.step - a.step || a.card - b.card);
  $('candidates').innerHTML = open.length
    ? `<p class="label">Cards with a line · confirm when the player calls</p>` + open.map(l => `<div class="item ${st.newLines.includes(l.card) ? 'new' : ''}"><div><b>Card ${l.card}</b> <span>since song #${songNo(l.step)}${l.lines > 1 ? ` · ${l.lines} lines` : ''}${st.newLines.includes(l.card) ? ' · new' : ''}</span></div><button type="button" class="pri" data-confirm="${l.card}" ${st.ended ? 'disabled' : ''}>Winner</button></div>`).join('')
    : `<p class="hint">No card has a line yet. They appear here as soon as one does; confirm when the player calls bingo.</p>`;
  if (document.activeElement !== $('playersIn')) $('playersIn').value = state.players;
  renderCheck();
}

function renderCheck() {
  const n = parseInt($('checkNo').value, 10), out = $('checkOut');
  if (!n || C.derive(state).error) { out.innerHTML = ''; return; }
  const card = C.cardsFor(state, state.current)[n - 1];
  if (!card) { out.innerHTML = `<p>No card ${n} (${state.cardsPerRound} printed).</p>`; return; }
  const played = new Set(C.status(state).played);
  const won = new Set(C.LINES.filter(l => l.every(i => card[i] === null || played.has(card[i]))).flat());
  const res = C.lineResult(card, played);
  out.innerHTML = `<p>${res.full ? 'Full house' : res.lines ? `Bingo · ${res.lines} line${res.lines > 1 ? 's' : ''}` : 'No line yet'}</p>` +
    cardHTML(card, songs(), { round: state.current + 1, number: n, marks: played, won });
  fitCells(out, MIN_PX);
}

function next() { if (commit({ type: 'next' })) started = Date.now(); }
$('nextBtn').addEventListener('click', next);
$('backBtn').addEventListener('click', () => { if (commit({ type: 'back' })) started = 0; });
$('skipBtn').addEventListener('click', () => { if (commit({ type: 'skip' })) started = 0; });
$('pickBtn').addEventListener('click', () => {
  const v = $('pick').value.trim();
  const st = C.status(state);
  const i = st.order.find(x => songText(x) === v) ?? st.order.find(x => C.songKey(songs()[x].title) === C.songKey(v));
  if (i === undefined) { toast('Choose a song of this round from the list.'); return; }
  if (commit({ type: 'play', song: i })) { $('pick').value = ''; started = Date.now(); }
});
function switchRound(r) {
  if (commit({ type: 'round', index: r })) { started = 0; $('checkNo').value = ''; renderCheck(); scrollTo(0, 0); }
}
$('roundTabs').addEventListener('click', e => { const b = e.target.closest('button[data-r]'); if (b) switchRound(+b.dataset.r); });
$('nextRound').addEventListener('click', () => switchRound(state.current + 1));
$('host').addEventListener('click', e => {
  const c = e.target.closest('[data-confirm]'), u = e.target.closest('[data-unconfirm]');
  if (c) commit({ type: 'confirm', card: +c.dataset.confirm });
  if (u) twice(u, 'Sure?', () => commit({ type: 'unconfirm', card: +u.dataset.unconfirm }));
});
$('checkNo').addEventListener('input', renderCheck);
$('playersIn').addEventListener('change', e => { if (!commit({ type: 'players', n: Number(e.target.value) })) renderHost(); });

document.addEventListener('keydown', e => {
  if (view() !== 'host' || e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); if (!$('nextBtn').disabled) next(); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); $('backBtn').click(); }
});

// Countdown cue only: it never stops the music.
setInterval(() => {
  const st = state && !C.derive(state).error && C.derive(state).songs.length ? C.status(state) : null;
  if (!st || st.now === null || !started) { $('timerBar').style.width = '0'; $('timerText').textContent = ''; return; }
  const left = Math.max(0, state.clipSeconds - (Date.now() - started) / 1000);
  $('timerBar').style.width = `${100 * (1 - left / state.clipSeconds)}%`;
  $('timerText').textContent = left > 0 ? `${Math.ceil(left)} s` : 'Time · next song when ready';
}, 250);

/* ---------- boot ---------- */

function render() {
  const v = view();
  renderNav();
  if (v === 'setup') renderSetup();
  if (v === 'print') renderPrint();
  if (v === 'host') renderHost();
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('storage', e => { if (e.key === 'music-bingo') { state = C.loadFrom(localStorage) ?? state; render(); } });

render();
document.fonts?.ready.then(render);
