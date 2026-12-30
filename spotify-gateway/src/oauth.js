import { gatewayError } from './errors.js';

export const SPOTIFY_READ_ONLY_SCOPES = Object.freeze([
  'user-read-private',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
]);

function base64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function randomBytes(length, cryptoImpl) {
  if (typeof cryptoImpl?.getRandomValues !== 'function') throw gatewayError('CONFIG_INVALID', 500, 'Secure random generation is required');
  return cryptoImpl.getRandomValues(new Uint8Array(length));
}

export async function createAuthorizationRequest(options = {}) {
  const cryptoImpl = options.crypto || globalThis.crypto;
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const state = base64Url(randomBytes(32, cryptoImpl));
  const codeVerifier = base64Url(randomBytes(64, cryptoImpl));
  const digest = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  const codeChallenge = base64Url(new Uint8Array(digest));
  const expiresAt = clock() + 10 * 60_000;
  const url = new URL('https://accounts.spotify.com/authorize');
  url.search = new URLSearchParams({
    response_type: 'code', client_id: String(options.clientId), redirect_uri: String(options.redirectUri),
    scope: SPOTIFY_READ_ONLY_SCOPES.join(' '), state, code_challenge_method: 'S256', code_challenge: codeChallenge,
  }).toString();
  return Object.freeze({ authorizationUrl: url.toString(), state, codeVerifier, expiresAt, scopes: SPOTIFY_READ_ONLY_SCOPES });
}

export function validateAuthorizationCallback(callbackUrl, pending, options = {}) {
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  if (!pending || pending.consumed === true) throw gatewayError('OAUTH_REPLAYED', 401, 'This authorization request was already used');
  if (!Number.isFinite(pending.expiresAt) || clock() >= pending.expiresAt) throw gatewayError('OAUTH_EXPIRED', 401, 'The authorization request expired');
  let callback;
  try { callback = new URL(String(callbackUrl)); } catch { throw gatewayError('OAUTH_CALLBACK_INVALID', 400, 'The authorization callback is invalid'); }
  const expected = new URL(String(options.redirectUri));
  if (callback.origin !== expected.origin || callback.pathname !== expected.pathname || callback.hash || expected.search) {
    throw gatewayError('OAUTH_REDIRECT_INVALID', 400, 'The authorization redirect is invalid');
  }
  const keys = [...callback.searchParams.keys()];
  const allowed = callback.searchParams.has('error') ? new Set(['error', 'state']) : new Set(['code', 'state']);
  if (!keys.length || new Set(keys).size !== keys.length || keys.some((key) => !allowed.has(key))) {
    throw gatewayError('OAUTH_CALLBACK_INVALID', 400, 'The authorization callback contains unexpected fields');
  }
  const state = callback.searchParams.get('state') || '';
  if (!state || state !== pending.state) throw gatewayError('OAUTH_STATE_INVALID', 401, 'The authorization state is invalid');
  const providerError = callback.searchParams.get('error');
  if (providerError) {
    if (providerError !== 'access_denied') throw gatewayError('OAUTH_PROVIDER_ERROR', 401, 'Spotify could not authorize this account');
    throw gatewayError('OAUTH_ACCESS_DENIED', 401, 'Spotify authorization was cancelled');
  }
  const code = callback.searchParams.get('code') || '';
  if (!code || code.length > 2048 || /[\u0000-\u001f\u007f]/.test(code)) throw gatewayError('OAUTH_CALLBACK_INVALID', 400, 'The authorization code is invalid');
  return Object.freeze({ code });
}
