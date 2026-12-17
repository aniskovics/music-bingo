// Spotify: log in (Authorization Code with PKCE, no secret needed), import a playlist, play a track.
// Tokens stay in this browser's localStorage only.
import { cleanTrackTitle } from './core.js';

const AUTH = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state';
const KEY = 'music-bingo-spotify';

export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };

const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function login(clientId) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  save({ ...load(), clientId, verifier, state });
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, scope: SCOPES, redirect_uri: redirectUri(), code_challenge_method: 'S256', code_challenge: challenge, state });
  location.assign(`${AUTH}/authorize?${q}`);
}

async function token(body) {
  const res = await fetch(`${AUTH}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error_description || j.error || `Spotify login failed (${res.status})`);
  const d = load();
  save({ ...d, access: j.access_token, refresh: j.refresh_token || d.refresh, expires: Date.now() + (j.expires_in - 60) * 1000 });
}

// Call once on page load: finishes a login that just came back from Spotify. Returns an error message or null.
export async function finishLogin() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  history.replaceState(null, '', redirectUri() + location.hash);
  const d = load();
  if (q.get('error')) return `Spotify login was cancelled (${q.get('error')}).`;
  if (q.get('state') !== d.state) return 'Spotify login did not match. Try connecting again.';
  try {
    await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), client_id: d.clientId, code_verifier: d.verifier });
    return null;
  } catch (e) { return e.message; }
}

export const connected = () => !!load().refresh;
export const logout = () => save({});

async function access() {
  const d = load();
  if (!d.refresh) throw new Error('Connect Spotify first.');
  if (!d.access || Date.now() > d.expires) await token({ grant_type: 'refresh_token', refresh_token: d.refresh, client_id: d.clientId });
  return load().access;
}

async function api(path, { method = 'GET', body, retry = 2 } = {}) {
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    method, headers: { Authorization: `Bearer ${await access()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && retry) { save({ ...load(), access: null }); return api(path, { method, body, retry: retry - 1 }); }
  if (res.status === 429 && retry) {
    await new Promise(r => setTimeout(r, Math.min(5, Number(res.headers.get('Retry-After')) || 1) * 1000));
    return api(path, { method, body, retry: retry - 1 });
  }
  if (res.status === 204) return null;
  const j = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = j?.error?.reason, msg = j?.error?.message || `Spotify error ${res.status}`;
    const err = new Error(
      reason === 'NO_ACTIVE_DEVICE' || res.status === 404 && path.includes('/me/player') ? 'No Spotify player found. Open the Spotify app on this laptop, play any song for a second, then try again.'
      : reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium is needed to control playback.'
      : res.status === 403 ? `Spotify refused: ${msg}. Check that this Spotify account is added under User Management in the Spotify developer dashboard.`
      : msg);
    err.status = res.status;
    throw err;
  }
  return j;
}

// All playable tracks of a playlist as { title, artist, uri }.
export async function importPlaylist(id) {
  const out = [];
  let url = `/playlists/${id}/items?limit=50`;
  try { await api(url); } catch (e) { if (e.status === 404) url = `/playlists/${id}/tracks?limit=50`; else throw e; }
  while (url) {
    const page = await api(url);
    for (const it of page.items ?? []) {
      const t = it.item ?? it.track;
      if (!t || t.type !== 'track' || t.is_local || !t.uri) continue;
      out.push({ title: cleanTrackTitle(t.name), artist: (t.artists ?? []).map(a => a.name).join(', '), uri: t.uri });
    }
    url = page.next;
  }
  return out;
}

async function device() {
  const { devices = [] } = await api('/me/player/devices');
  const d = devices.find(x => x.is_active) ?? devices.find(x => x.type === 'Computer') ?? devices[0];
  if (!d) throw new Error('No Spotify player found. Open the Spotify app on this laptop, then try again.');
  return d.id;
}

export async function play(uri) {
  await api(`/me/player/play?device_id=${encodeURIComponent(await device())}`, { method: 'PUT', body: { uris: [uri] } });
}

export async function pause() {
  try { await api('/me/player/pause', { method: 'PUT' }); } catch (e) { if (e.status !== 403) throw e; } // already paused
}

export async function resume() {
  await api(`/me/player/play?device_id=${encodeURIComponent(await device())}`, { method: 'PUT' });
}

export async function find(title, artist) {
  const q = `track:${title}${artist ? ` artist:${artist.split(',')[0]}` : ''}`;
  const j = await api(`/search?type=track&limit=1&q=${encodeURIComponent(q)}`);
  return j?.tracks?.items?.[0]?.uri ?? null;
}
