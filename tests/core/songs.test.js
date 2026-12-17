// Seam 1: song list text -> songs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSongs, cleanTrackTitle, playlistId, trackUri } from '../../src/core.js';

const titles = r => r.songs.map(s => s.title);

test('reads "Title - Artist" lines', () => {
  const r = parseSongs('Bohemian Rhapsody - Queen\nBillie Jean - Michael Jackson');
  assert.deepEqual(r.songs.map(s => [s.title, s.artist]), [
    ['Bohemian Rhapsody', 'Queen'],
    ['Billie Jean', 'Michael Jackson'],
  ]);
  assert.deepEqual(r.problems, []);
});

test('accepts en and em dashes and messy spacing', () => {
  const r = parseSongs('  Yellow –  Coldplay \nHalo—Beyoncé\nToxic   -   Britney Spears');
  assert.deepEqual(r.songs.map(s => [s.title, s.artist]), [
    ['Yellow', 'Coldplay'],
    ['Halo', 'Beyoncé'],
    ['Toxic', 'Britney Spears'],
  ]);
});

test('a title on its own has no artist', () => {
  const r = parseSongs('Africa');
  assert.deepEqual(r.songs.map(s => [s.title, s.artist]), [['Africa', '']]);
});

test('hyphens inside words are not separators', () => {
  const r = parseSongs('Take On Me - a-ha\nHey Ya! - OutKast');
  assert.deepEqual(r.songs.map(s => [s.title, s.artist]), [['Take On Me', 'a-ha'], ['Hey Ya!', 'OutKast']]);
});

test('splits on the last separator, so dashed titles keep their dash', () => {
  const r = parseSongs('Rock - Paper - Scissors - The Band');
  assert.deepEqual(r.songs.map(s => [s.title, s.artist]), [['Rock - Paper - Scissors', 'The Band']]);
});

test('skips blank lines and # comment lines', () => {
  const r = parseSongs('\n\n# Round themes are ignored\nYellow - Coldplay\n   \n');
  assert.deepEqual(titles(r), ['Yellow']);
  assert.deepEqual(r.problems, []);
});

test('removes duplicates ignoring case, accents, spaces and punctuation, and reports them', () => {
  const r = parseSongs('Halo - Beyoncé\nhalo - beyonce\nHALO  -  BEYONCÉ!\nYellow - Coldplay');
  assert.deepEqual(titles(r), ['Halo', 'Yellow']);
  assert.deepEqual(r.problems.map(p => [p.line, p.reason]), [[2, 'duplicate'], [3, 'duplicate']]);
});

test('same title by different artists is kept, and both squares name the artist', () => {
  const r = parseSongs('Hello - Adele\nHello - Lionel Richie\nYellow - Coldplay');
  assert.deepEqual(r.songs.map(s => s.label), ['Hello (Adele)', 'Hello (Lionel Richie)', 'Yellow']);
});

test('labels are just the title otherwise', () => {
  const r = parseSongs('Bad Guy - Billie Eilish');
  assert.equal(r.songs[0].label, 'Bad Guy');
});

test('reads an optional Spotify link or URI after a bar', () => {
  const r = parseSongs(
    'Yellow - Coldplay | spotify:track:3AJwUDP919kvQ9QcozQPxg\n' +
    'Halo - Beyoncé | https://open.spotify.com/track/4JehYebiI9JE8sR8MisGVb?si=abc\n' +
    'Toxic - Britney Spears');
  assert.deepEqual(r.songs.map(s => s.uri), [
    'spotify:track:3AJwUDP919kvQ9QcozQPxg',
    'spotify:track:4JehYebiI9JE8sR8MisGVb',
    '',
  ]);
  assert.deepEqual(titles(r), ['Yellow', 'Halo', 'Toxic']);
});

test('a broken Spotify link is reported but the song is kept', () => {
  const r = parseSongs('Yellow - Coldplay | spotify:album:123');
  assert.deepEqual(titles(r), ['Yellow']);
  assert.equal(r.songs[0].uri, '');
  assert.deepEqual(r.problems.map(p => [p.line, p.reason]), [[1, 'bad-link']]);
});

test('a line with only an artist part is reported', () => {
  const r = parseSongs(' - Coldplay');
  assert.deepEqual(r.songs, []);
  assert.deepEqual(r.problems.map(p => [p.line, p.reason]), [[1, 'no-title']]);
});

test('empty or missing input gives no songs and no crash', () => {
  for (const t of ['', '   \n\n', undefined, null]) {
    const r = parseSongs(t);
    assert.deepEqual(r.songs, []);
  }
});

test('Spotify track names lose remaster and edit suffixes', () => {
  assert.equal(cleanTrackTitle('Hey Jude - Remastered 2015'), 'Hey Jude');
  assert.equal(cleanTrackTitle('Bohemian Rhapsody - Remastered 2011'), 'Bohemian Rhapsody');
  assert.equal(cleanTrackTitle('Africa (Remastered)'), 'Africa');
  assert.equal(cleanTrackTitle('Uptown Funk (feat. Bruno Mars)'), 'Uptown Funk');
  assert.equal(cleanTrackTitle('Wake Me Up - Radio Edit'), 'Wake Me Up');
  assert.equal(cleanTrackTitle('Dancing Queen - 2014 Remaster'), 'Dancing Queen');
  assert.equal(cleanTrackTitle('September - Single Version'), 'September');
  assert.equal(cleanTrackTitle('Live and Let Die'), 'Live and Let Die');
  assert.equal(cleanTrackTitle('Smells Like Teen Spirit'), 'Smells Like Teen Spirit');
});

test('film, soundtrack and bonus-track notes are removed, but real titles with a dash stay', () => {
  // Real titles from the party playlist.
  assert.equal(cleanTrackTitle('More Than A Woman - From "Saturday Night Fever" Soundtrack'), 'More Than A Woman');
  assert.equal(cleanTrackTitle('It Must Have Been Love - From the Film "Pretty Woman"'), 'It Must Have Been Love');
  assert.equal(cleanTrackTitle('Meitene, Zeltene - Bonus track, 1994'), 'Meitene, Zeltene');
  assert.equal(cleanTrackTitle('Skyfall - From "Skyfall"'), 'Skyfall');
  assert.equal(cleanTrackTitle('Bang Bang (My Baby Shot Me Down) - 2005 Remaster'), 'Bang Bang (My Baby Shot Me Down)');
  assert.equal(cleanTrackTitle('Smoke on the Water - Live in Japan'), 'Smoke on the Water');
  assert.equal(cleanTrackTitle('Gimme! Gimme! Gimme! (A Man After Midnight)'), 'Gimme! Gimme! Gimme! (A Man After Midnight)');
  assert.equal(cleanTrackTitle('From Me to You'), 'From Me to You');
  assert.equal(cleanTrackTitle('Ob-La-Di, Ob-La-Da'), 'Ob-La-Di, Ob-La-Da');
});

test('playlist links are understood in their common forms', () => {
  assert.equal(playlistId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1a2b'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(playlistId('https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(playlistId('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(playlistId('37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(playlistId('https://open.spotify.com/album/1A2GTWGtFfWp7KSQTwWOyo'), null);
  assert.equal(playlistId('hello'), null);
  assert.equal(playlistId('https://open.spotify.com/playlist/0vYzxIhq4pbxE5vdCixHn3'), '0vYzxIhq4pbxE5vdCixHn3');
});

test('track links are turned into track URIs', () => {
  assert.equal(trackUri('https://open.spotify.com/track/4JehYebiI9JE8sR8MisGVb?si=x'), 'spotify:track:4JehYebiI9JE8sR8MisGVb');
  assert.equal(trackUri('spotify:track:4JehYebiI9JE8sR8MisGVb'), 'spotify:track:4JehYebiI9JE8sR8MisGVb');
  assert.equal(trackUri('spotify:episode:4JehYebiI9JE8sR8MisGVb'), null);
});
