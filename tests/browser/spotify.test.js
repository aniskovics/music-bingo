// Spotify adapter against a fake Spotify Web API (fetch replaced inside the page).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch } from './chrome.js';

const ROOT = new URL('../../', import.meta.url).pathname;
let server, chrome, page;

before(async () => {
  server = await serve(ROOT);
  chrome = await launch();
  page = chrome.page;
  await page.goto(server.url + '/tests/browser/blank.html');
});
after(async () => { await chrome?.close(); server?.close(); });

// Installs a fake Spotify in the page. routes: { 'METHOD path-prefix': [status, body] | fn }
const fake = routes => page.eval(routes => {
  localStorage.setItem('music-bingo-spotify', JSON.stringify({ clientId: 'c', refresh: 'r', access: 'a', expires: Date.now() + 1e6 }));
  window.calls = [];
  window.fetch = async (url, opts = {}) => {
    const u = new URL(url), key = `${opts.method ?? 'GET'} ${u.pathname}`;
    window.calls.push({ key, search: u.search, body: opts.body ?? null });
    const hit = Object.keys(routes).filter(k => key.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    const [status, body] = hit ? routes[hit] : [404, { error: { status: 404, message: 'Not found' } }];
    return new Response(status === 204 ? null : JSON.stringify(typeof body === 'string' ? JSON.parse(body) : body), { status });
  };
}, routes);

const track = (name, artists, id, extra = {}) => ({ type: 'track', name, uri: `spotify:track:${id}`, is_local: false, artists: artists.map(n => ({ name: n })), ...extra });

test('imports every page of a playlist, cleaning titles and skipping what cannot be played', async () => {
  await fake({
    'GET /v1/playlists/P/items': [200, {
      items: [
        { item: track('Hey Jude - Remastered 2015', ['The Beatles'], 'A'.repeat(22)) },
        { item: track('Uptown Funk (feat. Bruno Mars)', ['Mark Ronson', 'Bruno Mars'], 'B'.repeat(22)) },
        { item: null },
        { item: { type: 'episode', name: 'A podcast', uri: 'spotify:episode:x' } },
        { item: track('My local file', ['Me'], 'C'.repeat(22), { is_local: true }) },
      ],
      next: null,
    }],
  });
  const got = await page.eval(async () => (await import('/src/spotify.js')).importPlaylist('P'));
  assert.deepEqual(got, [
    { title: 'Hey Jude', artist: 'The Beatles', uri: `spotify:track:${'A'.repeat(22)}` },
    { title: 'Uptown Funk', artist: 'Mark Ronson, Bruno Mars', uri: `spotify:track:${'B'.repeat(22)}` },
  ]);
});

test('falls back to the older playlist API shape and follows next pages', async () => {
  await page.eval(() => {
    localStorage.setItem('music-bingo-spotify', JSON.stringify({ clientId: 'c', refresh: 'r', access: 'a', expires: Date.now() + 1e6 }));
    const T = (n, id) => ({ track: { type: 'track', name: n, uri: `spotify:track:${id.repeat(22)}`, artists: [{ name: 'X' }] } });
    window.fetch = async url => {
      const u = new URL(url);
      if (u.pathname.endsWith('/items')) return new Response('{"error":{"status":404}}', { status: 404 });
      if (u.searchParams.get('offset') === '50') return new Response(JSON.stringify({ items: [T('Two', 'b')], next: null }));
      return new Response(JSON.stringify({ items: [T('One', 'a')], next: 'https://api.spotify.com/v1/playlists/P/tracks?offset=50&limit=50' }));
    };
  });
  const got = await page.eval(async () => (await import('/src/spotify.js')).importPlaylist('P'));
  assert.deepEqual(got.map(t => t.title), ['One', 'Two']);
});

test('play sends the track to the active Spotify player', async () => {
  await fake({
    'GET /v1/me/player/devices': [200, { devices: [{ id: 'phone', type: 'Smartphone', is_active: false }, { id: 'laptop', type: 'Computer', is_active: true }] }],
    'PUT /v1/me/player/play': [204, null],
  });
  await page.eval(async () => (await import('/src/spotify.js')).play('spotify:track:XYZ'));
  const call = await page.eval(() => window.calls.find(c => c.key === 'PUT /v1/me/player/play'));
  assert.equal(call.search, '?device_id=laptop');
  assert.deepEqual(JSON.parse(call.body), { uris: ['spotify:track:XYZ'] });
});

test('with no Spotify app open, play explains what to do', async () => {
  await fake({ 'GET /v1/me/player/devices': [200, { devices: [] }] });
  const msg = await page.eval(async () => { try { await (await import('/src/spotify.js')).play('spotify:track:X'); return 'no error'; } catch (e) { return e.message; } });
  assert.match(msg, /Open the Spotify app/);
});

test('without Premium, play says Premium is needed', async () => {
  await fake({
    'GET /v1/me/player/devices': [200, { devices: [{ id: 'd', type: 'Computer', is_active: true }] }],
    'PUT /v1/me/player/play': [403, { error: { status: 403, message: 'Premium required', reason: 'PREMIUM_REQUIRED' } }],
  });
  const msg = await page.eval(async () => { try { await (await import('/src/spotify.js')).play('spotify:track:X'); return 'no error'; } catch (e) { return e.message; } });
  assert.match(msg, /Premium/);
});

test('an expired login is refreshed automatically before calling Spotify', async () => {
  await page.eval(() => {
    localStorage.setItem('music-bingo-spotify', JSON.stringify({ clientId: 'c', refresh: 'r', access: 'old', expires: 0 }));
    window.calls = [];
    window.fetch = async (url, opts = {}) => {
      window.calls.push({ url: String(url), auth: opts.headers?.Authorization ?? null });
      if (String(url).includes('/api/token')) return new Response(JSON.stringify({ access_token: 'new', expires_in: 3600 }));
      return new Response(JSON.stringify({ tracks: { items: [{ uri: 'spotify:track:found' }] } }));
    };
  });
  const uri = await page.eval(async () => (await import('/src/spotify.js')).find('Yellow', 'Coldplay'));
  const calls = await page.eval(() => window.calls);
  assert.equal(uri, 'spotify:track:found');
  assert.match(calls[0].url, /accounts\.spotify\.com\/api\/token/);
  assert.equal(calls[1].auth, 'Bearer new');
});

test('not connected gives a clear message instead of a crash', async () => {
  await page.eval(() => localStorage.removeItem('music-bingo-spotify'));
  const msg = await page.eval(async () => { try { await (await import('/src/spotify.js')).find('x', ''); return 'no error'; } catch (e) { return e.message; } });
  assert.match(msg, /Connect Spotify first/);
});
