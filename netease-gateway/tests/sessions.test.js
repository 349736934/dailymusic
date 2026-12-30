import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionCodec, serializeSessionCookie, serializeSessionCookieClear } from '../src/sessions.js';

const SECRET = 'unit-test-session-secret-32-bytes-minimum';

test('sealed sessions round-trip, reject tampering, and enforce expiry', async () => {
  let now = 1_000_000;
  const codec = createSessionCodec(SECRET, globalThis.crypto, () => now);
  const token = await codec.seal({ authorizationHandle: 'unit-auth-handle', csrf: 'unit-csrf' }, now + 60_000);
  const opened = await codec.open(token);

  assert.deepEqual(opened, { authorizationHandle: 'unit-auth-handle', csrf: 'unit-csrf' });
  const last = token.at(-1);
  const tampered = token.slice(0, -1) + (last === 'a' ? 'b' : 'a');
  await assert.rejects(codec.open(tampered), (error) => error.code === 'SESSION_INVALID' && error.status === 401);
  now += 60_001;
  await assert.rejects(codec.open(token), (error) => error.code === 'SESSION_EXPIRED' && error.status === 401);
});

test('production session cookies are host-only, HttpOnly, Secure, and SameSite None', () => {
  const cookie = serializeSessionCookie('sealed-token', { production: true, maxAgeSeconds: 900 });

  assert.match(cookie, /^__Host-mineradio_netease=sealed-token;/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=900/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=None/);
  assert.doesNotMatch(cookie, /Domain=/);
  assert.match(serializeSessionCookieClear({ production: true }), /Max-Age=0/);
});

test('development cookies remain HttpOnly and explicit without claiming Secure', () => {
  const cookie = serializeSessionCookie('dev-token', { production: false, maxAgeSeconds: 60 });

  assert.match(cookie, /^mineradio_netease=dev-token;/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(cookie, /Secure/);
});

