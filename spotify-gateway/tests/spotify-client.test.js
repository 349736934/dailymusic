import assert from 'node:assert/strict';
import test from 'node:test';
import { createSpotifyClient } from '../src/spotify-client.js';

const CLIENT_ID = 'spotify-public-client-id-1234567890';
const REDIRECT = 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/spotify';
const APPROVED = 'user-read-private user-library-read playlist-read-private playlist-read-collaborative';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('token exchange is PKCE-only and rejects any granted scope above the fixed ceiling', async () => {
  const requests = [];
  const client = createSpotifyClient({ clientId: CLIENT_ID, redirectUri: REDIRECT, fetch: async (url, init) => {
    requests.push({ url: String(url), init });
    return json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600, scope: `${APPROVED} streaming` });
  }, clock: () => 1000 });
  await assert.rejects(
    client.exchangeCode({ code: 'code', codeVerifier: 'verifier' }),
    (error) => error.code === 'SPOTIFY_SCOPE_INVALID',
  );
  const body = new URLSearchParams(requests[0].init.body);
  assert.equal(requests[0].url, 'https://accounts.spotify.com/api/token');
  assert.equal(body.get('code_verifier'), 'verifier');
  assert.equal(body.get('client_id'), CLIENT_ID);
  assert.equal(body.has('client_secret'), false);
});

test('read-only methods call only current official February 2026 endpoints', async () => {
  const urls = [];
  const responses = new Map([
    ['/v1/me', { account_id: 'stable', display_name: 'User' }],
    ['/v1/search', { tracks: { items: [], total: 0 } }],
    ['/v1/me/playlists', { items: [], total: 0 }],
    ['/v1/playlists/playlist1', { id: 'playlist1', name: 'List', items: { total: 0 } }],
    ['/v1/playlists/playlist1/items', { items: [], total: 0 }],
    ['/v1/me/tracks', { items: [], total: 0 }],
  ]);
  const client = createSpotifyClient({ clientId: CLIENT_ID, redirectUri: REDIRECT, fetch: async (url) => {
    const parsed = new URL(url);
    urls.push(parsed.pathname);
    return json(responses.get(parsed.pathname));
  }, clock: () => 1000 });
  const authorization = { accessToken: 'access', refreshToken: 'refresh', expiresAt: 999999, scope: APPROVED };
  await client.getProfile({ authorization });
  await client.search({ authorization, query: 'User', type: 'track', limit: 10, offset: 0 });
  await client.getPlaylists({ authorization, limit: 20, offset: 0 });
  await client.getPlaylist({ authorization, playlistId: 'playlist1', limit: 20, offset: 0 });
  await client.getSavedTracks({ authorization, limit: 20, offset: 0 });
  assert.deepEqual(urls.sort(), [...responses.keys()].sort());
  assert.equal(urls.some((url) => url.includes('/player') || url.endsWith('/tracks/') || url.includes('/lyrics')), false);
});
