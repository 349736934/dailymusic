import { gatewayError } from './errors.js';
import { SPOTIFY_READ_ONLY_SCOPES } from './oauth.js';

const ACCOUNTS_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_ORIGIN = 'https://api.spotify.com';
const APPROVED_SCOPES = new Set(SPOTIFY_READ_ONLY_SCOPES);

function safeText(value, maximum = 1000) {
  return String(value ?? '').slice(0, maximum);
}

function imageUrl(images) {
  return Array.isArray(images) && images[0]?.url ? safeText(images[0].url, 2048) : '';
}

function artists(value) {
  return Array.isArray(value) ? value.map((artist) => safeText(artist?.name, 300)).filter(Boolean) : [];
}

function normalizeTrack(track) {
  const rawId = safeText(track?.id, 128);
  const names = artists(track?.artists);
  return Object.freeze({
    providerId: 'spotify', id: rawId ? `spotify:${rawId}` : '', providerTrackId: rawId,
    name: safeText(track?.name, 500), title: safeText(track?.name, 500), artist: names.join(', '), artists: names,
    album: safeText(track?.album?.name, 500), duration: Math.max(0, Number(track?.duration_ms) || 0) / 1000,
    durationMs: Math.max(0, Number(track?.duration_ms) || 0), artworkUrl: imageUrl(track?.album?.images),
    externalUrl: safeText(track?.external_urls?.spotify, 2048), explicit: track?.explicit === true,
    playable: false, availability: 'metadata-only',
  });
}

function normalizePlaylist(playlist) {
  const rawId = safeText(playlist?.id, 128);
  return Object.freeze({
    providerId: 'spotify', id: rawId ? `spotify:${rawId}` : '', providerPlaylistId: rawId,
    name: safeText(playlist?.name, 500), description: safeText(playlist?.description, 2000),
    artworkUrl: imageUrl(playlist?.images), externalUrl: safeText(playlist?.external_urls?.spotify, 2048),
    total: Math.max(0, Number(playlist?.items?.total ?? playlist?.tracks?.total) || 0),
  });
}

function page(source, transform, limit, offset) {
  const items = Array.isArray(source?.items) ? source.items.map(transform).filter((item) => item.id) : [];
  return Object.freeze({ items, total: Math.max(items.length, Number(source?.total) || 0), limit, offset });
}

async function parseUpstream(response) {
  const contentType = String(response.headers.get('content-type') || '');
  let body = null;
  if (contentType.includes('application/json')) {
    try { body = await response.json(); } catch { body = null; }
  }
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    const code = response.status === 401 ? 'SPOTIFY_AUTHORIZATION_EXPIRED' : response.status === 429 ? 'SPOTIFY_RATE_LIMITED' : 'SPOTIFY_UPSTREAM_ERROR';
    throw gatewayError(code, response.status === 401 ? 401 : response.status === 429 ? 429 : 502, 'Spotify could not complete the request', retryable);
  }
  if (!body || typeof body !== 'object') throw gatewayError('SPOTIFY_RESPONSE_INVALID', 502, 'Spotify returned an invalid response');
  return body;
}

export function createSpotifyClient(options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch;
  const clientId = String(options.clientId || '');
  const redirectUri = String(options.redirectUri || '');
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const timeoutMs = Math.max(1000, Math.min(20000, Number(options.timeoutMs) || 10000));
  if (typeof fetchImpl !== 'function' || !clientId || !redirectUri) throw gatewayError('CONFIG_INVALID', 500, 'Spotify client configuration is incomplete');

  async function fetchWithTimeout(url, init) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try { return await fetchImpl(url, { ...init, signal: controller.signal, redirect: 'error' }); }
    catch (error) { if (error?.name === 'AbortError') throw gatewayError('SPOTIFY_TIMEOUT', 504, 'Spotify took too long to respond', true); throw gatewayError('SPOTIFY_UNAVAILABLE', 503, 'Spotify is unavailable', true); }
    finally { clearTimeout(timer); }
  }

  function authorization(value) {
    const accessToken = safeText(value?.accessToken, 4096);
    const refreshToken = safeText(value?.refreshToken, 4096);
    const expiresAt = Number(value?.expiresAt);
    if (!accessToken || !refreshToken || !Number.isFinite(expiresAt)) throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to Spotify first');
    return { accessToken, refreshToken, expiresAt, scope: safeText(value?.scope, 1000) };
  }

  async function tokenRequest(parameters) {
    const response = await fetchWithTimeout(ACCOUNTS_TOKEN_URL, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(parameters).toString(),
    });
    const body = await parseUpstream(response);
    const accessToken = safeText(body.access_token, 4096);
    if (!accessToken || !Number.isFinite(Number(body.expires_in))) throw gatewayError('SPOTIFY_RESPONSE_INVALID', 502, 'Spotify returned an invalid token response');
    return { accessToken, refreshToken: safeText(body.refresh_token, 4096), expiresAt: clock() + Number(body.expires_in) * 1000, scope: safeText(body.scope, 1000) };
  }

  function checkedScope(value, requireAll) {
    const scopes = String(value || '').split(/\s+/).filter(Boolean);
    if (scopes.some((scope) => !APPROVED_SCOPES.has(scope))
      || (requireAll && SPOTIFY_READ_ONLY_SCOPES.some((scope) => !scopes.includes(scope)))) {
      throw gatewayError('SPOTIFY_SCOPE_INVALID', 502, 'Spotify returned an unexpected authorization scope');
    }
    return scopes.join(' ');
  }

  async function exchangeCode(input) {
    const token = await tokenRequest({ grant_type: 'authorization_code', code: input.code, redirect_uri: redirectUri, client_id: clientId, code_verifier: input.codeVerifier });
    if (!token.refreshToken) throw gatewayError('SPOTIFY_RESPONSE_INVALID', 502, 'Spotify did not return a refresh token');
    return { ...token, scope: checkedScope(token.scope, true) };
  }

  async function refresh(current) {
    const token = await tokenRequest({ grant_type: 'refresh_token', refresh_token: current.refreshToken, client_id: clientId });
    const scope = token.scope ? checkedScope(token.scope, true) : checkedScope(current.scope, true);
    return { ...token, scope, refreshToken: token.refreshToken || current.refreshToken };
  }

  async function authorized(input, path) {
    let current = authorization(input.authorization);
    if (current.expiresAt <= clock() + 30_000) current = await refresh(current);
    const response = await fetchWithTimeout(`${API_ORIGIN}${path}`, { headers: { authorization: `Bearer ${current.accessToken}` } });
    return { body: await parseUpstream(response), authorization: current };
  }

  return Object.freeze({
    exchangeCode,
    async getProfile(input) {
      const result = await authorized(input, '/v1/me');
      const body = result.body;
      return { data: Object.freeze({ providerId: 'spotify', id: safeText(body.account_id || body.id, 128), displayName: safeText(body.display_name, 500), avatarUrl: imageUrl(body.images), externalUrl: safeText(body.external_urls?.spotify, 2048), authenticated: true }), authorization: result.authorization };
    },
    async search(input) {
      const params = new URLSearchParams({ q: input.query, type: input.type, limit: String(input.limit), offset: String(input.offset) });
      const result = await authorized(input, `/v1/search?${params}`);
      const source = result.body[`${input.type}s`];
      const transform = input.type === 'track' ? normalizeTrack : input.type === 'playlist' ? normalizePlaylist : (item) => Object.freeze({ providerId: 'spotify', id: item?.id ? `spotify:${item.id}` : '', name: safeText(item?.name, 500), artworkUrl: imageUrl(item?.images), externalUrl: safeText(item?.external_urls?.spotify, 2048), playable: false, availability: 'metadata-only' });
      return { data: page(source, transform, input.limit, input.offset), authorization: result.authorization };
    },
    async getPlaylists(input) {
      const params = new URLSearchParams({ limit: String(input.limit), offset: String(input.offset) });
      const result = await authorized(input, `/v1/me/playlists?${params}`);
      return { data: page(result.body, normalizePlaylist, input.limit, input.offset), authorization: result.authorization };
    },
    async getPlaylist(input) {
      const playlistId = input.playlistId;
      const params = new URLSearchParams({ limit: String(input.limit), offset: String(input.offset) });
      const [metadata, contents] = await Promise.all([
        authorized(input, `/v1/playlists/${playlistId}`),
        authorized(input, `/v1/playlists/${playlistId}/items?${params}`),
      ]);
      return { data: Object.freeze({ playlist: normalizePlaylist(metadata.body), tracks: page(contents.body, (entry) => normalizeTrack(entry?.item), input.limit, input.offset).items, total: Math.max(0, Number(contents.body?.total) || 0) }), authorization: contents.authorization };
    },
    async getSavedTracks(input) {
      const params = new URLSearchParams({ limit: String(input.limit), offset: String(input.offset) });
      const result = await authorized(input, `/v1/me/tracks?${params}`);
      return { data: page(result.body, (entry) => normalizeTrack(entry?.track), input.limit, input.offset), authorization: result.authorization };
    },
  });
}
