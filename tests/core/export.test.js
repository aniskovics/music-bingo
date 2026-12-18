// Seam 1 (file import) and round links for Spotify playlists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, songsFromExport, roundLinks, newGame, reduce, orderFor, derive } from '../../src/core.js';

const ID = c => c.repeat(22);

test('CSV fields with quotes, commas, doubled quotes and line breaks are read correctly', () => {
  const rows = parseCsv('a,b,c\n"x, y","say ""hi""","two\nlines"\r\nplain,,end');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'say "hi"', 'two\nlines'], ['plain', '', 'end']]);
});

test('a leading byte-order mark and a trailing newline are ignored', () => {
  assert.deepEqual(parseCsv('﻿a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('an Exportify file becomes song lines with Spotify links, in playlist order', () => {
  const csv = [
    '"Track URI","Track Name","Artist URI(s)","Artist Name(s)","Album Name"',
    `"spotify:track:${ID('A')}","Hey Jude - Remastered 2015","spotify:artist:x","The Beatles","Hey Jude"`,
    `"spotify:track:${ID('B')}","Uptown Funk (feat. Bruno Mars)","spotify:artist:y,spotify:artist:z","Mark Ronson,Bruno Mars","Uptown Special"`,
    `"spotify:track:${ID('C')}","September","spotify:artist:w","Earth, Wind & Fire","The Best Of"`,
  ].join('\n');
  const r = songsFromExport(csv);
  assert.equal(r.count, 3);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.text, [
    `Hey Jude - The Beatles | spotify:track:${ID('A')}`,
    `Uptown Funk - Mark Ronson, Bruno Mars | spotify:track:${ID('B')}`,
    `September - Earth, Wind & Fire | spotify:track:${ID('C')}`,
  ].join('\n'));
});

test('other exporters\' column names are understood too', () => {
  const a = songsFromExport(`Spotify ID,Track Name,Artist Name(s)\n${ID('D')},Yellow,Coldplay`);
  assert.equal(a.text, `Yellow - Coldplay | spotify:track:${ID('D')}`);
  const b = songsFromExport(`Position,Spotify URI,Track name,Artist Name\n1,spotify:track:${ID('E')},Toxic,Britney Spears`);
  assert.equal(b.text, `Toxic - Britney Spears | spotify:track:${ID('E')}`);
  const c = songsFromExport(`Title,Artist,Spotify URL\nHalo,Beyoncé,https://open.spotify.com/track/${ID('F')}?si=1`);
  assert.equal(c.text, `Halo - Beyoncé | spotify:track:${ID('F')}`);
});

test('podcast episodes, local files and empty rows are skipped and reported', () => {
  const csv = ['Track URI,Track Name,Artist Name(s)',
    `spotify:track:${ID('A')},Africa,Toto`,
    'spotify:episode:abc,A podcast,Someone',
    'spotify:local:::My+Song:200,My Song,Me',
    ',,',
  ].join('\n');
  const r = songsFromExport(csv);
  assert.equal(r.count, 1);
  assert.deepEqual(r.skipped.map(s => [s.row, s.reason]), [[3, 'not-a-song'], [4, 'not-a-song'], [5, 'empty']]);
});

test('a file that is not a song export says so', () => {
  assert.match(songsFromExport('name,email\nA,b@c').error, /song title/);
  assert.match(songsFromExport('').error, /empty/);
});

test('a title with a bar or a spaced dash still reads back correctly', () => {
  const r = songsFromExport(`Track URI,Track Name,Artist Name(s)\nspotify:track:${ID('G')},Rock | Roll,Band\nspotify:track:${ID('H')},Love - Live Version,Singer`);
  const g = newGame({ songsText: r.text });
  assert.deepEqual(derive(g).songs.map(s => [s.title, s.artist, s.uri]), [
    ['Rock / Roll', 'Band', `spotify:track:${ID('G')}`],
    ['Love', 'Singer', `spotify:track:${ID('H')}`],
  ]);
});

/* ---- Round links ---- */

const linked = n => [...Array(n)].map((_, i) => `Song ${i + 1} - Artist | spotify:track:${String(i).padStart(22, 'x')}`).join('\n');

test('round links list every song of the round in play order, one web link per line', () => {
  const s = newGame({ songsText: linked(90), seed: 'p', rounds: 3 });
  const r = roundLinks(s, 1);
  const order = orderFor(s, 1), songs = derive(s).songs;
  assert.equal(r.count, 30);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.text.split('\n'), order.map(i => `https://open.spotify.com/track/${songs[i].uri.split(':')[2]}`));
});

test('songs without a Spotify link are reported, because the playlist would skip them', () => {
  const text = linked(80) + '\nNo Link Song - Someone';
  const s = newGame({ songsText: text, seed: 'p', rounds: 3 });
  const all = [0, 1, 2].map(r => roundLinks(s, r));
  assert.deepEqual(all.flatMap(r => r.missing.map(m => m.title)), ['No Link Song']);
  assert.equal(all.reduce((n, r) => n + r.count, 0), 80);
});

test('round links do not change once the game has been played or locked', () => {
  let s = newGame({ songsText: linked(90), seed: 'p' });
  const before = roundLinks(s, 0).text;
  s = reduce(reduce(s, { type: 'lock' }).state, { type: 'next' }).state;
  assert.equal(roundLinks(s, 0).text, before);
});

test('Exportify escapes a comma inside an artist name; the card shows the plain comma', () => {
  // Seen in a real export: "Black Country\, New Road" is one band, next to a list of artists.
  const csv = [
    '"Track URI","Track Name","Artist Name(s)"',
    `"spotify:track:${ID('A')}","Concorde","Black Country\\, New Road"`,
    `"spotify:track:${ID('B')}","Duet","Black Country\\, New Road,Someone Else"`,
  ].join('\n');
  assert.equal(songsFromExport(csv).text, [
    `Concorde - Black Country, New Road | spotify:track:${ID('A')}`,
    `Duet - Black Country, New Road, Someone Else | spotify:track:${ID('B')}`,
  ].join('\n'));
});
