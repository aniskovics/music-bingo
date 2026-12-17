import * as C from './core.js';
import { cardHTML, fitCells, printDocument, roundName, esc } from './print.js';
import * as S from './spotify.js';

const $ = id => document.getElementById(id);
const DEFAULT_PLAYLIST = 'https://open.spotify.com/playlist/0vYzxIhq4pbxE5vdCixHn3';
const MIN_PX = 9;

const ERRORS = {
  locked: 'Cards are printed, so this is locked. Unlock first if you really need to change it (printed cards will no longer match).',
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

let state = C.loadFrom(localStorage) ?? C.newGame({ playlist: DEFAULT_PLAYLIST });
let started = 0; // when the current song started (ms), for the countdown
const found = (() => { try { return JSON.parse(localStorage.getItem('music-bingo-found')) || {}; } catch { return {}; } })();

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
  if (!C.saveTo(localStorage, state)) toast('This browser is not saving progress. Export the game file as a backup.');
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
const copied = new Set();
const playlistTitle = r => `Bingo Round ${r + 1}`;

/* ---------- routing ---------- */

const VIEWS = ['setup', 'print', 'host'];
function view() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : (state.locked ? 'host' : 'setup');
  for (const id of VIEWS) $(id).classList.toggle('on', id === v);
  for (const a of $('nav').querySelectorAll('a')) a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + v) && a.setAttribute('aria-current', 'page');
  return v;
}

/* ---------- 1 songs ---------- */

function renderSetup() {
  const d = C.derive(state);
  const lock = state.locked;
  $('lockNote').hidden = !lock;
  for (const id of ['songs', 'seed', 'rounds', 'import', 'newSeed', 'playlist', 'csvFile']) $(id).disabled = lock;
  $('fileBox').hidden = lock;
  if (document.activeElement !== $('songs')) $('songs').value = state.songsText;
  for (const [id, key] of [['seed', 'seed'], ['rounds', 'rounds'], ['prizes', 'prizes'], ['players', 'players'], ['cards', 'cardsPerRound'], ['playlist', 'playlist'], ['clientId', 'clientId']]) {
    if (document.activeElement !== $(id)) $(id).value = state[key];
  }
  $('redirect').textContent = S.redirectUri();
  $('spStatus').textContent = S.connected() ? 'Spotify connected.' : 'Connect Spotify (below) to import.';
  $('spConnect').textContent = S.connected() ? 'Disconnect' : 'Connect';
  const reasons = { duplicate: p => `duplicate of line ${p.of}, left out`, 'no-title': () => 'no title, left out', 'bad-link': () => 'Spotify link not understood, song kept without it' };
  const smallest = d.pools.length ? Math.min(...d.pools.map(p => p.length)) : 0;
  $('problems').innerHTML = [
    ...(d.error ? [`<li><b>${esc(d.error)}</b></li>`] : []),
    ...(!d.error && smallest < 45 ? [`<li><b>Only ${smallest} songs per round: cards share most songs, so many players will get a line at once. Aim for 50–60 per round (${50 * state.rounds}+ songs in total).</b></li>`] : []),
    ...d.problems.map(p => `<li>Line ${p.line}: ${esc(p.text)} · ${reasons[p.reason](p)}</li>`),
  ].join('');
  const perRound = d.pools.map(p => p.length);
  const linked = d.songs.filter(s => s.uri).length;
  $('summary').innerHTML = [
    [d.songs.length, 'songs'],
    [perRound.length ? Math.min(...perRound) : 0, 'songs per round'],
    [state.cardsPerRound * state.rounds, 'cards to print'],
    [d.songs.length ? `${Math.round(100 * linked / d.songs.length)}%` : '–', 'linked to Spotify'],
  ].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');
}

const setupFields = { songs: 'songsText', seed: 'seed', rounds: 'rounds', prizes: 'prizes', players: 'players', cards: 'cardsPerRound', playlist: 'playlist', clientId: 'clientId' };
for (const [id, key] of Object.entries(setupFields)) {
  $(id).addEventListener(id === 'songs' ? 'input' : 'change', e => {
    const v = e.target.type === 'number' || id === 'rounds' ? Number(e.target.value) : e.target.value;
    if (!commit({ type: 'setup', patch: { [key]: v } })) renderSetup();
  });
}
$('songs').addEventListener('blur', renderSetup);
$('newSeed').addEventListener('click', () => {
  const w = ['disco', 'vinyl', 'encore', 'chorus', 'groove', 'tempo', 'bassline', 'remix', 'jukebox', 'riff'];
  commit({ type: 'setup', patch: { seed: `${w[Math.floor(Math.random() * w.length)]}-${Math.floor(Math.random() * 900 + 100)}` } });
});
$('unlock').addEventListener('click', e => twice(e.target, 'Click again: printed cards will stop matching if you change songs', () => commit({ type: 'unlock' })));

async function importFile(file) {
  if (!file) return;
  if (state.locked) { toast(ERRORS.locked); return; }
  const r = C.songsFromExport(await file.text());
  if (r.error) { toast(r.error); return; }
  if (!r.count) { toast('No songs found in that file.'); return; }
  commit({ type: 'setup', patch: { songsText: r.text } });
  toast(`Imported ${r.count} songs${r.skipped.length ? ` (${r.skipped.length} rows skipped: podcasts, local files or empty)` : ''}.`);
}
$('csvFile').addEventListener('change', e => { importFile(e.target.files[0]); e.target.value = ''; });
for (const el of [$('songs'), $('fileBox')]) {
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('drop'); importFile(e.dataTransfer.files[0]); });
}

$('spConnect').addEventListener('click', () => {
  if (S.connected()) { S.logout(); renderSetup(); return; }
  const id = $('clientId').value.trim();
  if (!/^[0-9a-f]{32}$/i.test(id)) { toast('Paste the 32-character Client ID from your Spotify developer app first.'); return; }
  commit({ type: 'setup', patch: { clientId: id } });
  S.login(id);
});

$('import').addEventListener('click', async e => {
  const id = C.playlistId($('playlist').value);
  if (!id) { toast('That is not a Spotify playlist link.'); return; }
  if (!S.connected()) { toast('Connect Spotify first (Game → Spotify app client ID).'); return; }
  const go = async () => {
    try {
      $('spStatus').textContent = 'Importing…';
      const tracks = await S.importPlaylist(id);
      const text = tracks.map(t => `${t.title} - ${t.artist} | ${t.uri}`).join('\n');
      commit({ type: 'setup', patch: { songsText: text, playlist: $('playlist').value.trim() } });
      toast(`Imported ${tracks.length} songs.`);
    } catch (err) { toast(err.message); renderSetup(); }
  };
  if (state.songsText.trim()) twice(e.target, 'Replace list?', go); else go();
});

/* ---------- 2 print ---------- */

function renderPrint() {
  const d = C.derive(state);
  const boxes = $('printRounds');
  const checked = new Set([...boxes.querySelectorAll('input:checked')].map(i => +i.value));
  boxes.innerHTML = [...Array(state.rounds)].map((_, r) =>
    `<label><input type="checkbox" value="${r}" ${checked.size ? (checked.has(r) ? 'checked' : '') : 'checked'}> ${esc(roundLabel(r))}</label>`).join('');
  $('printBtn').disabled = !!d.error;
  $('links').innerHTML = d.error ? '' : [...Array(state.rounds)].map((_, r) => {
    const l = C.roundLinks(state, r);
    const warn = l.missing.length ? ` · <b>${l.missing.length} without a Spotify link</b> (${esc(l.missing.slice(0, 3).map(m => m.title).join(', '))}${l.missing.length > 3 ? '…' : ''}): add links on the Songs page` : '';
    return `<div class="linkrow"><div><b>${esc(playlistTitle(r))}</b><span>${l.count} songs${warn}</span></div><button type="button" data-copy="${r}">${copied.has(`${state.seed}|${r}`) ? 'Copied ✓' : 'Copy links'}</button></div>`;
  }).join('');
  if (d.error) { $('previews').innerHTML = `<p class="warn">${esc(d.error)}</p>`; return; }
  $('previews').innerHTML = [...Array(state.rounds)].map((_, r) => cardHTML(C.cardsFor(state, r)[0], d.songs, { round: r + 1, number: 1 })).join('');
  fitCells($('previews'), MIN_PX);
}

$('links').addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  const r = +b.dataset.copy, l = C.roundLinks(state, r);
  try {
    await navigator.clipboard.writeText(l.text);
    copied.add(`${state.seed}|${r}`); b.textContent = 'Copied ✓';
    toast(`${l.count} links copied. Paste them into the Spotify playlist “${playlistTitle(r)}”.`);
    if (!state.locked) commit({ type: 'lock' });
  } catch { toast('Copying was blocked by the browser. Try again, or use Chrome.'); }
});

$('printBtn').addEventListener('click', () => {
  const rounds = [...$('printRounds').querySelectorAll('input:checked')].map(i => +i.value);
  if (!rounds.length) { toast('Choose at least one round to print.'); return; }
  const w = window.open('', '_blank');
  if (!w) { toast('Your browser blocked the print window. Allow pop-ups for this page.'); return; }
  w.document.write(printDocument(state, rounds));
  w.document.close();
  if (!state.locked) commit({ type: 'lock' });
});

$('exportBtn').addEventListener('click', () => {
  if (!state.locked && !C.derive(state).error) commit({ type: 'lock' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([C.serialize(state)], { type: 'application/json' }));
  a.download = `music-bingo-${state.seed}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

$('importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const r = C.restore(await file.text());
  if (!r.ok) { toast(r.error); return; }
  state = r.state;
  C.saveTo(localStorage, state);
  toast(`Game ${state.seed} imported.`);
  location.hash = '#host';
  render();
});

/* ---------- 3 host ---------- */

const songText = i => songs()[i] ? `${songs()[i].title}${songs()[i].artist ? ' · ' + songs()[i].artist : ''}` : '';

function renderHost() {
  const d = C.derive(state);
  $('roundTabs').innerHTML = [...Array(state.rounds)].map((_, r) =>
    `<button type="button" data-r="${r}" aria-pressed="${r === state.current}">${esc(roundLabel(r))}</button>`).join('');
  if (d.error) { $('nowTitle').textContent = 'Set up songs first'; $('nowArtist').textContent = d.error; return; }
  const st = C.status(state), list = songs();
  const now = st.now !== null ? list[st.now] : null;
  const pos = i => st.order.indexOf(i) + 1;
  $('posNo').textContent = now ? pos(st.now) : '–';
  $('posOf').textContent = `of ${st.order.length}`;
  $('playlistName').textContent = `Spotify: play “${playlistTitle(state.current)}”, shuffle off`;
  $('nowTitle').textContent = now ? now.title : state.play[state.current].played.length ? '—' : 'Press Next to start';
  $('nowArtist').textContent = now ? now.artist : '';
  $('upNext').innerHTML = st.upNext !== null ? `<b>#${pos(st.upNext)}</b> <span class="t">${esc(list[st.upNext].title)}</span> <span>${esc(list[st.upNext].artist)}</span>` : 'End of this round';
  $('nextBtn').disabled = st.upNext === null;
  $('backBtn').disabled = !state.play[state.current].played.length;
  $('skipBtn').disabled = st.now === null;
  $('pauseBtn').hidden = !S.connected();
  const used = new Set([...st.played]);
  $('pickList').innerHTML = st.order.filter(i => !used.has(i)).map(i => `<option value="${esc(songText(i))}">`).join('');
  const entries = state.play[state.current].played;
  $('playedList').innerHTML = entries.map(e => `<li class="${e.skipped ? 'skip' : ''}">${esc(songText(e.song))}</li>`).join('');

  const valid = st.winners.filter(w => w.valid).length;
  $('winCount').textContent = `${valid} / ${st.needed}`;
  $('ended').hidden = !st.ended;
  $('ended').textContent = st.ended ? `Round over: ${st.needed} winners${st.alsoWin.length ? `. Also won on the deciding song: card ${st.alsoWin.join(', ')}` : ''}.` : '';
  $('winners').innerHTML = st.winners.map((w, i) => `<div class="item ${w.valid ? '' : 'bad'}"><div><b>${i + 1}. Card ${w.card}</b> <span>${w.valid ? `line on song ${w.step}` : 'no longer has a line (undone)'}</span></div><button type="button" data-unconfirm="${w.card}">Remove</button></div>`).join('');
  const won = new Set(st.winners.map(w => w.card));
  const open = st.lines.filter(l => !won.has(l.card));
  $('candidates').innerHTML = open.length ? open.map(l => `<div class="item ${st.newLines.includes(l.card) ? 'new' : ''}"><div><b>Card ${l.card}</b> <span>line on song ${l.step}${l.lines > 1 ? ` · ${l.lines} lines` : ''}${st.newLines.includes(l.card) ? ' · just now' : ''}</span></div><button type="button" class="pri" data-confirm="${l.card}">Winner</button></div>`).join('')
    : '<p class="hint">None yet. Cards appear here as soon as they have a line; confirm when the player calls bingo.</p>';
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

async function playCurrent() {
  started = Date.now();
  if (!S.connected()) return;
  const st = C.status(state);
  if (st.now === null) return;
  const s = songs()[st.now];
  $('spMsg').hidden = true;
  try {
    let uri = s.uri || found[C.songKey(s.title + '|' + s.artist)];
    if (!uri) {
      uri = await S.find(s.title, s.artist);
      if (!uri) throw new Error(`“${s.title}” was not found on Spotify. Play it by hand or press “Couldn't play”.`);
      found[C.songKey(s.title + '|' + s.artist)] = uri;
      try { localStorage.setItem('music-bingo-found', JSON.stringify(found)); } catch {}
    }
    await S.play(uri);
  } catch (e) { $('spMsg').textContent = e.message; $('spMsg').hidden = false; }
}

function next() { if (commit({ type: 'next' })) playCurrent(); }
$('nextBtn').addEventListener('click', next);
$('backBtn').addEventListener('click', () => { if (commit({ type: 'back' })) started = 0; });
$('skipBtn').addEventListener('click', () => { if (commit({ type: 'skip' })) started = 0; });
let paused = false;
$('pauseBtn').addEventListener('click', async () => {
  try {
    if (paused) { await S.resume(); paused = false; } else { await S.pause(); paused = true; }
    $('pauseBtn').textContent = paused ? 'Resume' : 'Pause';
  } catch (e) { toast(e.message); }
});
$('pickBtn').addEventListener('click', () => {
  const v = $('pick').value.trim();
  const st = C.status(state);
  const i = st.order.find(x => songText(x) === v) ?? st.order.find(x => C.songKey(songs()[x].title) === C.songKey(v));
  if (i === undefined) { toast('Choose a song of this round from the list.'); return; }
  if (commit({ type: 'play', song: i })) { $('pick').value = ''; playCurrent(); }
});
$('roundTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-r]');
  if (b && commit({ type: 'round', index: +b.dataset.r })) started = 0;
});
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
  const st = state && !C.derive(state).error ? C.status(state) : null;
  if (!st || st.now === null || !started) { $('timerBar').style.width = '0'; $('timerText').textContent = ''; return; }
  const left = Math.max(0, state.clipSeconds - (Date.now() - started) / 1000);
  $('timerBar').style.width = `${100 * (1 - left / state.clipSeconds)}%`;
  $('timerText').textContent = left > 0 ? `${Math.ceil(left)} s of ${state.clipSeconds} s` : `${state.clipSeconds} s up · press Next when ready`;
}, 250);

/* ---------- boot ---------- */

function render() {
  const v = view();
  if (v === 'setup') renderSetup();
  if (v === 'print') renderPrint();
  if (v === 'host') renderHost();
}
addEventListener('hashchange', render);
addEventListener('storage', e => { if (e.key === 'music-bingo') { state = C.loadFrom(localStorage) ?? state; render(); } });

S.finishLogin().then(err => {
  if (err) toast(err); else if (S.connected() && location.search === '') renderSetup();
});
render();
document.fonts?.ready.then(render);
