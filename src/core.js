// Music bingo core: pure logic, no DOM. Used by the app (browser) and the tests (Node).

/* ---------- Seeded randomness ---------- */
// The same text always gives the same sequence, in every browser and in Node.

export function hash(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

export function rng(text) {
  let a = hash(String(text));
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ---------- Rounds, cards, play order ---------- */

export const SIZE = 5, CENTER = 12, PER_CARD = SIZE * SIZE - 1;

// Song indices 0..count-1 dealt randomly into rounds whose sizes differ by at most one.
export function splitRounds(count, seed, rounds) {
  const order = shuffle([...Array(count)].map((_, i) => i), rng(`${seed}|split`));
  const base = Math.floor(count / rounds), extra = count % rounds, out = [];
  let at = 0;
  for (let r = 0; r < rounds; r++) {
    const n = base + (r < extra ? 1 : 0);
    out.push(order.slice(at, at + n));
    at += n;
  }
  return out;
}

// Cards 1..count for one round. Card n depends only on the pool, game code, round and
// the cards before it, so printing more cards later never changes earlier ones.
export function makeCards(pool, seed, round, count) {
  if (pool.length < PER_CARD) {
    throw new Error(`Each card needs ${PER_CARD} songs, but round ${round} has only ${pool.length}.`);
  }
  const cards = [], seen = new Set();
  for (let n = 1; n <= count; n++) {
    for (let attempt = 0; ; attempt++) {
      const pick = shuffle(pool, rng(`${seed}|r${round}|c${n}|${attempt}`)).slice(0, PER_CARD);
      const card = [...pick.slice(0, CENTER), null, ...pick.slice(CENTER)];
      const key = card.join(',');
      if (!seen.has(key)) { seen.add(key); cards.push(card); break; }
    }
  }
  return cards;
}

export const makeCard = (pool, seed, round, n) => makeCards(pool, seed, round, n)[n - 1];

export const playOrder = (pool, seed, round) => shuffle(pool, rng(`${seed}|r${round}|order`));

/* ---------- Songs ---------- */

// Text used to decide whether two songs are the same: case, accents, spacing and punctuation ignored.
export const songKey = s => String(s ?? '')
  .normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const ID = '([A-Za-z0-9]{22})';

export function trackUri(text) {
  const m = String(text ?? '').match(new RegExp(`(?:open\\.spotify\\.com/(?:intl-[a-z-]+/)?track/|spotify:track:)${ID}`));
  return m ? `spotify:track:${m[1]}` : null;
}

export function playlistId(text) {
  const t = String(text ?? '').trim();
  const m = t.match(new RegExp(`(?:open\\.spotify\\.com/(?:intl-[a-z-]+/)?playlist/|spotify:playlist:)${ID}`));
  if (m) return m[1];
  return /^[A-Za-z0-9]{22}$/.test(t) ? t : null;
}

// "Hey Jude - Remastered 2015" -> "Hey Jude". Only strips release notes, never parts of
// the title: a note is a trailing " - …" or bracket that names a release, not the song.
const NOTE_WORDS = String.raw`remaster(?:ed)?|remix|mix|edit|version|acoustic|instrumental|explicit|demo|mono|stereo|`
  + String.raw`unreleased|re-?recorded|recorded|recording|revisited|sessions?|soundtrack|ao vivo|en vivo|en directo|bande originale|bonus track`;
// Text after the last spaced dash; hyphens inside words ("A-Trak") are not separators.
const SEG = String.raw`(?:(?!\s[-–—]\s).)*`;
const DASH_NOTE = new RegExp(String.raw`\s+[-–—]\s+(?:(?:${SEG}\b(?:${NOTE_WORDS})\b|${SEG}versij|`
  + String.raw`${SEG}\btake(?:\s+\d+)?\s*$|show\s+\d+\s*$|\d{4}\s*$)${SEG}$|(?:from|live|bonus track)\b.*$)`, 'iu');
const BRACKET_NOTE = new RegExp(String.raw`\s*[([](?:(?:feat\.?|ft\.?|featuring|with|arr\.)\s[^)\]]*|`
  + String.raw`[^)\]]*\b(?:${NOTE_WORDS})\b[^)\]]*|live(?:\s+(?:at|in|from)\b[^)\]]*)?)[)\]]\s*$`, 'iu');

export function cleanTrackTitle(name) {
  let t = String(name ?? '').trim(), prev;
  do {
    prev = t;
    t = t.replace(BRACKET_NOTE, '').replace(DASH_NOTE, '').trim();
  } while (t !== prev);
  return t;
}

// Last " - " (or an en/em dash) separates title from artist, so "a-ha" and dashed titles survive.
const SPLIT = /^(.*)(?:\s+[-–—]\s+|\s*[–—]\s*)(.*)$/;

export function parseSongs(text) {
  const songs = [], problems = [], seen = new Map();
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    let t = raw.trim();
    if (!t || t.startsWith('#')) return;
    let uri = '';
    const bar = t.lastIndexOf('|');
    if (bar !== -1) {
      const link = t.slice(bar + 1).trim();
      t = t.slice(0, bar).trim();
      if (link) {
        uri = trackUri(link) ?? '';
        if (!uri) problems.push({ line, text: raw.trim(), reason: 'bad-link' });
      }
    }
    if (/^[-–—](\s|$)/.test(t)) { problems.push({ line, text: raw.trim(), reason: 'no-title' }); return; }
    const m = t.match(SPLIT);
    const title = (m ? m[1] : t).trim(), artist = (m ? m[2] : '').trim();
    if (!songKey(title)) { problems.push({ line, text: raw.trim(), reason: 'no-title' }); return; }
    const key = songKey(title) + '|' + songKey(artist);
    if (seen.has(key)) { problems.push({ line, text: raw.trim(), reason: 'duplicate', of: seen.get(key) }); return; }
    seen.set(key, line);
    songs.push({ title, artist, uri, line });
  });
  // A title that appears more than once (different artists) names its artist on the card.
  const count = new Map();
  for (const s of songs) count.set(songKey(s.title), (count.get(songKey(s.title)) ?? 0) + 1);
  for (const s of songs) s.label = count.get(songKey(s.title)) > 1 && s.artist ? `${s.title} (${s.artist})` : s.title;
  return { songs, problems };
}

/* ---------- Lines on a card ---------- */

export const LINES = (() => {
  const L = [], seq = f => [...Array(SIZE)].map((_, i) => f(i));
  for (let r = 0; r < SIZE; r++) L.push(seq(c => r * SIZE + c));
  for (let c = 0; c < SIZE; c++) L.push(seq(r => r * SIZE + c));
  L.push(seq(i => i * SIZE + i), seq(i => i * SIZE + SIZE - 1 - i));
  return L;
})();

export function lineResult(card, played) {
  const on = i => card[i] === null || played.has(card[i]);
  return { lines: LINES.filter(l => l.every(on)).length, full: card.every((_, i) => on(i)) };
}

/* ---------- Game state ---------- */

const APP = 'music-bingo', VERSION = 1;
const LOCKED_FIELDS = ['songsText', 'seed', 'rounds'];
const LIMITS = { rounds: [1, 5], cardsPerRound: [1, 500], players: [1, 500], prizes: [1, 20], clipSeconds: [5, 300], roundMinutes: [3, 120] };
const DEFAULTS = { songsText: '', seed: '', rounds: 3, cardsPerRound: 25, players: 22, prizes: 3, clipSeconds: 45, roundMinutes: 15, playlist: '', clientId: '', locked: false, current: 0 };

const clampInt = (v, [lo, hi], fallback) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
const emptyRound = () => ({ played: [], winners: [] });

// Builds a valid state from anything (a new game, an old save, a hand-edited file).
function sanitize(o) {
  const s = { app: APP, version: VERSION };
  for (const k of ['songsText', 'seed', 'playlist', 'clientId']) s[k] = typeof o[k] === 'string' ? o[k] : DEFAULTS[k];
  for (const k of Object.keys(LIMITS)) s[k] = clampInt(o[k], LIMITS[k], DEFAULTS[k]);
  if (s.cardsPerRound < s.players) s.cardsPerRound = s.players;
  s.locked = o.locked === true;
  s.current = clampInt(o.current, [0, s.rounds - 1], 0);
  const pools = derive(s).pools;
  s.play = [...Array(s.rounds)].map((_, r) => {
    const src = Array.isArray(o.play) && o.play[r] && typeof o.play[r] === 'object' ? o.play[r] : {};
    const pool = new Set(pools[r] ?? []), seen = new Set();
    const played = (Array.isArray(src.played) ? src.played : [])
      .filter(e => e && Number.isInteger(e.song) && pool.has(e.song) && !seen.has(e.song) && seen.add(e.song))
      .map(e => (e.skipped === true ? { song: e.song, skipped: true } : { song: e.song }));
    const winners = [...new Set((Array.isArray(src.winners) ? src.winners : [])
      .filter(c => Number.isInteger(c) && c >= 1 && c <= s.cardsPerRound))];
    return { played, winners };
  });
  return s;
}

export function newGame(over = {}) {
  const seed = over.seed ?? `game-${Math.floor(Math.random() * 1e6)}`;
  return sanitize({ ...DEFAULTS, ...over, seed });
}

// Derived data is cached by the inputs that decide the printed cards.
const cache = new Map();
const remember = (key, make) => {
  if (!cache.has(key)) { if (cache.size > 50) cache.clear(); cache.set(key, make()); }
  return cache.get(key);
};

export function derive(s) {
  return remember(`d|${s.rounds}|${s.seed}|${s.songsText}`, () => {
    const { songs, problems } = parseSongs(s.songsText);
    const pools = splitRounds(songs.length, s.seed, s.rounds);
    const short = pools.findIndex(p => p.length < PER_CARD);
    const error = !songs.length ? 'Add songs to make cards.'
      : short !== -1 ? `Each card needs ${PER_CARD} songs, but round ${short + 1} has only ${pools[short].length}. Add songs or use fewer rounds (${songs.length} songs need ${PER_CARD * s.rounds} for ${s.rounds} rounds).`
      : null;
    return { songs, problems, pools, error };
  });
}

export function cardsFor(s, r) {
  const d = derive(s);
  if (d.error || !d.pools[r]) return [];
  return remember(`c|${r}|${s.cardsPerRound}|${s.rounds}|${s.seed}|${s.songsText}`, () => makeCards(d.pools[r], s.seed, r + 1, s.cardsPerRound));
}

export const orderFor = (s, r) => {
  const d = derive(s);
  return d.pools[r] ? remember(`o|${r}|${s.rounds}|${s.seed}|${s.songsText}`, () => playOrder(d.pools[r], s.seed, r + 1)) : [];
};

export function status(s, r = s.current) {
  const order = orderFor(s, r), entries = s.play[r]?.played ?? [], cards = cardsFor(s, r);
  const played = entries.filter(e => !e.skipped).map(e => e.song);
  const skipped = entries.filter(e => e.skipped).map(e => e.song);
  const used = new Set(entries.map(e => e.song));
  const last = entries.at(-1);
  // Step (1-based count of counted songs) at which each card first had a line.
  const stepOf = new Map(), set = new Set();
  played.forEach((song, i) => {
    set.add(song);
    cards.forEach((card, c) => {
      if (!stepOf.has(c + 1) && card.includes(song) && lineResult(card, set).lines) stepOf.set(c + 1, i + 1);
    });
  });
  const inPlay = c => c <= s.players;
  const now = new Set(played);
  const lines = [...stepOf].filter(([c]) => inPlay(c)).sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .map(([card, step]) => ({ card, step, lines: lineResult(cards[card - 1], now).lines }));
  const winners = (s.play[r]?.winners ?? []).map(card => ({ card, step: stepOf.get(card) ?? null, valid: stepOf.has(card) }));
  const valid = winners.filter(w => w.valid);
  const ended = valid.length >= s.prizes;
  const decider = ended ? Math.max(...valid.slice(0, s.prizes).map(w => w.step)) : null;
  const won = new Set(winners.map(w => w.card));
  return {
    round: r, order, played, skipped,
    now: last && !last.skipped ? last.song : null,
    upNext: order.find(x => !used.has(x)) ?? null,
    remaining: order.length - used.size,
    lines, winners, ended, needed: s.prizes,
    alsoWin: ended ? lines.filter(l => l.step === decider && !won.has(l.card)).map(l => l.card) : [],
    newLines: lines.filter(l => l.step === played.length && played.length > 0).map(l => l.card),
  };
}

const fail = (state, error) => ({ state, error });

export function reduce(state, a = {}) {
  const s = structuredClone(state), r = s.current, round = () => s.play[r];
  switch (a.type) {
    case 'setup': {
      const patch = a.patch ?? {};
      if (state.locked && LOCKED_FIELDS.some(k => k in patch && patch[k] !== state[k])) return fail(state, 'locked');
      const next = { ...s, ...patch };
      for (const k of Object.keys(LIMITS)) if (k in patch) next[k] = clampInt(patch[k], LIMITS[k], s[k]);
      if (next.cardsPerRound < next.players) return fail(state, 'fewer-cards-than-players');
      return { state: sanitize(next) };
    }
    case 'players': return reduce(state, { type: 'setup', patch: { players: a.n } });
    case 'lock': s.locked = true; return { state: s };
    case 'unlock': s.locked = false; return { state: s };
    case 'round':
      if (!Number.isInteger(a.index) || a.index < 0 || a.index >= s.rounds) return fail(state, 'no-such-round');
      s.current = a.index; return { state: s };
    case 'next': {
      const up = status(state).upNext;
      if (up === null) return fail(state, 'round-finished');
      round().played.push({ song: up }); return { state: s };
    }
    case 'play': {
      if (!derive(s).pools[r]?.includes(a.song)) return fail(state, 'not-in-round');
      const i = round().played.findIndex(e => e.song === a.song);
      if (i !== -1 && !round().played[i].skipped) return fail(state, 'already-played');
      if (i !== -1) round().played.splice(i, 1);
      round().played.push({ song: a.song }); return { state: s };
    }
    case 'skip': {
      const last = round().played.at(-1);
      if (!last || last.skipped) return fail(state, 'nothing-to-skip');
      last.skipped = true; return { state: s };
    }
    case 'mark': {
      // Marks a song already reached (step 1..n) as not played, or as played again.
      const e = round().played[a.step - 1];
      if (!Number.isInteger(a.step) || !e) return fail(state, 'not-played-yet');
      e.skipped = !!a.skipped; return { state: s };
    }
    case 'back':
      if (!round().played.length) return fail(state, 'nothing-to-undo');
      round().played.pop(); return { state: s };
    case 'confirm': {
      if (!Number.isInteger(a.card) || a.card < 1 || a.card > s.cardsPerRound) return fail(state, 'no-such-card');
      if (round().winners.includes(a.card)) return fail(state, 'already');
      const card = cardsFor(s, r)[a.card - 1];
      if (!card || !lineResult(card, new Set(status(state).played)).lines) return fail(state, 'no-line');
      round().winners.push(a.card); return { state: s };
    }
    case 'unconfirm':
      round().winners = round().winners.filter(c => c !== a.card); return { state: s };
    default: return fail(state, 'unknown-action');
  }
}

/* ---------- Memory ---------- */

export const serialize = s => JSON.stringify(s);

export function restore(text) {
  let o;
  try { o = JSON.parse(text); } catch { o = null; }
  if (!o || typeof o !== 'object' || o.app !== APP) return { ok: false, error: 'This is not a music bingo game file.' };
  if (typeof o.version === 'number' && o.version > VERSION) return { ok: false, error: 'This game file was made by a newer version of the tool.' };
  return { ok: true, state: sanitize(o) };
}

const KEY = 'music-bingo';
export function saveTo(storage, s) {
  try { storage.setItem(KEY, serialize(s)); return true; } catch { return false; }
}
export function loadFrom(storage) {
  try {
    const t = storage?.getItem(KEY);
    if (!t) return null;
    const r = restore(t);
    return r.ok ? r.state : null;
  } catch { return null; }
}

/* ---------- Song files (Exportify and similar) ---------- */

export function parseCsv(text) {
  const rows = [], s = String(text ?? '').replace(/^﻿/, '');
  let row = [], field = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const COLUMNS = {
  uri: /^(track uri|spotify uri|uri|spotify id|track id|spotify url|spotify link|url|link|id|spotify - id)$/,
  title: /^(track name|track title|song name|song title|name|title|song|track)$/,
  artist: /^(artist name\(s\)|artist names?|artist\(s\)|artists?)$/,
};

// A playlist export (CSV) -> song list text ("Title - Artist | spotify:track:…"), in file order.
export function songsFromExport(text) {
  const rows = parseCsv(text).filter((r, i) => i === 0 || r.length > 1 || r[0] !== '');
  if (!rows.length || !rows[0].some(c => c.trim())) return { error: 'The file is empty.' };
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, re]) => [k, head.findIndex(h => re.test(h))]));
  if (col.title === -1 || (col.artist === -1 && col.uri === -1)) return { error: 'This file has no song title column. Export the playlist with Exportify and try again.' };
  const lines = [], skipped = [];
  rows.slice(1).forEach((r, i) => {
    const row = i + 2, cell = k => (col[k] === -1 ? '' : (r[col[k]] ?? '').trim());
    if (!r.some(c => c.trim())) { skipped.push({ row, reason: 'empty' }); return; }
    let uri = '';
    if (cell('uri')) {
      uri = trackUri(cell('uri')) ?? (/^[A-Za-z0-9]{22}$/.test(cell('uri')) ? `spotify:track:${cell('uri')}` : '');
      if (!uri) { skipped.push({ row, reason: 'not-a-song' }); return; }
    }
    const title = cleanTrackTitle(cell('title')).replace(/\|/g, '/');
    if (!title) { skipped.push({ row, reason: 'empty' }); return; }
    // Artists are separated by commas; Exportify writes a comma inside one name as "\,".
    const artist = cell('artist').replace(/\|/g, '/').split(/(?<!\\),/).map(x => x.replace(/\\,/g, ',').trim()).filter(Boolean).join(', ');
    lines.push(`${title}${artist ? ` - ${artist}` : ''}${uri ? ` | ${uri}` : ''}`);
  });
  return { text: lines.join('\n'), count: lines.length, skipped };
}

// The round's songs as web links in play order, ready to paste into a Spotify playlist.
export function roundLinks(s, r) {
  const songs = derive(s).songs, links = [], missing = [];
  for (const i of orderFor(s, r)) {
    const id = songs[i].uri.split(':')[2];
    if (id) links.push(`https://open.spotify.com/track/${id}`); else missing.push(songs[i]);
  }
  return { text: links.join('\n'), count: links.length, missing };
}

/* ---------- Round length estimate ---------- */

// Simulates rounds to estimate how many songs it takes until `prizes` different cards have a line.
// Returns { songs: median, crowded: share of rounds where more than `prizes` win on the deciding song }.
const estimates = new Map();
export function estimateRound(pool, players, prizes, games = 80) {
  if (pool < PER_CARD) return null;
  const key = `${pool}|${players}|${prizes}|${games}`;
  if (estimates.has(key)) return estimates.get(key);
  const songs = [...Array(pool).keys()], lengths = [];
  let crowded = 0;
  const need = Math.min(prizes, players);
  for (let g = 0; g < games; g++) {
    const cards = makeCards(songs, `estimate-${g}`, 0, players);
    const order = shuffle(songs, rng(`estimate-${g}|order`));
    const played = new Set(), won = new Set();
    for (let i = 0; i < order.length; i++) {
      played.add(order[i]);
      cards.forEach((c, k) => { if (!won.has(k) && lineResult(c, played).lines) won.add(k); });
      if (won.size >= need) { lengths.push(i + 1); if (won.size > need) crowded++; break; }
    }
  }
  lengths.sort((a, b) => a - b);
  const r = { songs: lengths[Math.floor(lengths.length / 2)], crowded: crowded / games };
  estimates.set(key, r);
  return r;
}

// The smallest round (in songs) that lasts about `minutes` when each song plays `clipSeconds`.
// The most rounds (at most 3) a playlist fills with 40+ songs each; fewer songs per round
// and many players share most songs, so several win at once. 0 when even one round is short.
export const roundsFit = count => [3, 2, 1].find(r => Math.floor(count / r) >= 40) ?? 0;

export function songsNeeded(minutes, clipSeconds, players, prizes, max = 300) {
  const target = Math.ceil((minutes * 60) / clipSeconds);
  let lo = PER_CARD, hi = max;
  if (estimateRound(lo, players, prizes).songs >= target) return lo;
  if (estimateRound(hi, players, prizes).songs < target) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (estimateRound(mid, players, prizes).songs >= target) hi = mid; else lo = mid;
  }
  return hi;
}
