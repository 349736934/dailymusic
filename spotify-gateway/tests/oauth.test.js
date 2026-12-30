import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuthorizationRequest, validateAuthorizationCallback } from '../src/oauth.js';

const CLIENT_ID = 'spotify-public-client-id-1234567890';
const REDIRECT = 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/spotify';

test('OAuth start creates one-time state and S256 PKCE without a client secret', async () => {
  const pending = await createAuthorizationRequest({ clientId: CLIENT_ID, redirectUri: REDIRECT, clock: () => 1000 });
  const url = new URL(pending.authorizationUrl);
  assert.equal(url.origin, 'https://accounts.spotify.com');
  assert.equal(url.pathname, '/authorize');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT);
  assert.equal(url.searchParams.has('client_secret'), false);
  assert.equal(pending.state.length >= 32, true);
  assert.equal(pending.codeVerifier.length >= 43, true);
  assert.equal(pending.expiresAt, 601000);
});

test('OAuth callback rejects state/session mismatch, expiry, replay shape, and wrong redirect', async () => {
  const pending = await createAuthorizationRequest({ clientId: CLIENT_ID, redirectUri: REDIRECT, clock: () => 1000 });
  const good = `${REDIRECT}?code=official-code&state=${pending.state}`;
  assert.deepEqual(validateAuthorizationCallback(good, pending, { redirectUri: REDIRECT, clock: () => 2000 }), { code: 'official-code' });
  assert.throws(() => validateAuthorizationCallback(good, { ...pending, state: 'wrong' }, { redirectUri: REDIRECT, clock: () => 2000 }), /OAUTH_STATE_INVALID/);
  assert.throws(() => validateAuthorizationCallback(good, { ...pending, expiresAt: 1500 }, { redirectUri: REDIRECT, clock: () => 2000 }), /OAUTH_EXPIRED/);
  assert.throws(() => validateAuthorizationCallback(`${good}&unexpected=x`, pending, { redirectUri: REDIRECT, clock: () => 2000 }), /OAUTH_CALLBACK_INVALID/);
  assert.throws(() => validateAuthorizationCallback(good.replace('.chromiumapp.org', '.example'), pending, { redirectUri: REDIRECT, clock: () => 2000 }), /OAUTH_REDIRECT_INVALID/);
});

test('provider denial is normalized without accepting an authorization code', async () => {
  const pending = await createAuthorizationRequest({ clientId: CLIENT_ID, redirectUri: REDIRECT, clock: () => 1000 });
  assert.throws(
    () => validateAuthorizationCallback(`${REDIRECT}?error=access_denied&state=${pending.state}`, pending, { redirectUri: REDIRECT, clock: () => 2000 }),
    (error) => error.code === 'OAUTH_ACCESS_DENIED' && error.status === 401,
  );
});
