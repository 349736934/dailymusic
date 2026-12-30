import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createCorsPolicy } from '../src/cors.js';
import { assertCsrf, createCsrfToken } from '../src/csrf.js';
import { createRateLimiter } from '../src/rate-limit.js';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

const read = (relativeUrl) => fs.readFileSync(new URL(relativeUrl, import.meta.url), 'utf8');

test('production gateway is pinned to the official CLI and contains no private API client', () => {
  const packageJson = JSON.parse(read('../package.json'));
  assert.equal(packageJson.dependencies['@music163/ncm-cli'], '0.1.7');
  assert.equal(packageJson.dependencies['@vercel/blob'], '2.8.0');
  assert.equal(packageJson.dependencies.qrcode, '1.5.4');
  assert.equal(Object.keys(packageJson.dependencies).some((name) => /NeteaseCloudMusicApi/i.test(name)), false);

  const productionSource = [
    '../src/config.js',
    '../src/index.js',
    '../src/ncm-cli-runner.js',
    '../src/ncm-cli-state.js',
    '../src/ncm-cli-blob-state.js',
    '../src/ncm-cli-snapshot.js',
    '../src/ncm-cli-transport.js',
    '../src/vercel-adapter.js',
  ].map(read).join('\n');
  assert.doesNotMatch(productionSource, /NeteaseCloudMusicApi|\/(?:weapi|eapi)\b/i);
  assert.doesNotMatch(productionSource, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
});

test('CORS accepts only exact configured origins and emits a narrow preflight policy', () => {
  const policy = createCorsPolicy([ORIGIN]);
  const request = new Request('https://gateway.test/api/netease/session', { headers: { origin: ORIGIN } });

  assert.equal(policy.assertOrigin(request), ORIGIN);
  const headers = policy.headers(ORIGIN);
  assert.equal(headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(headers.get('access-control-allow-credentials'), 'true');
  assert.equal(headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  assert.equal(headers.get('access-control-allow-headers'), 'Content-Type, X-MineRadio-CSRF, X-MineRadio-Extension-Origin');
  assert.equal(headers.get('vary'), 'Origin');

  for (const origin of [
    'chrome-extension://abcdefghijklmnopabcdefghijklmnoa',
    `${ORIGIN}.example.com`,
    'https://example.com',
    '',
  ]) {
    const denied = new Request('https://gateway.test/api/netease/session', { headers: origin ? { origin } : {} });
    assert.throws(() => policy.assertOrigin(denied), (error) => error.code === 'ORIGIN_FORBIDDEN' && error.status === 403);
  }
});

test('CORS accepts an exact extension attestation only when service-worker Origin is absent', () => {
  const policy = createCorsPolicy([ORIGIN]);
  const serviceWorkerRequest = new Request('https://gateway.test/api/netease/session', {
    headers: { 'x-mineradio-extension-origin': ORIGIN },
  });
  assert.equal(policy.assertOrigin(serviceWorkerRequest), ORIGIN);

  const spoofedWebsite = new Request('https://gateway.test/api/netease/session', {
    headers: {
      origin: 'https://attacker.example',
      'x-mineradio-extension-origin': ORIGIN,
    },
  });
  assert.throws(() => policy.assertOrigin(spoofedWebsite), (error) => error.code === 'ORIGIN_FORBIDDEN');
});

test('state-changing requests require the session CSRF value while reads remain exempt', () => {
  const token = createCsrfToken({ getRandomValues(bytes) { bytes.fill(7); return bytes; } });
  assert.equal(token.length >= 32, true);

  const getRequest = new Request('https://gateway.test/api/netease/session');
  assert.equal(assertCsrf(getRequest, { csrf: token }), true);

  const post = new Request('https://gateway.test/api/netease/logout', {
    method: 'POST', headers: { 'x-mineradio-csrf': token },
  });
  assert.equal(assertCsrf(post, { csrf: token }), true);

  const missing = new Request('https://gateway.test/api/netease/logout', { method: 'POST' });
  assert.throws(() => assertCsrf(missing, { csrf: token }), (error) => error.code === 'CSRF_INVALID' && error.status === 403);
  const wrong = new Request('https://gateway.test/api/netease/logout', {
    method: 'POST', headers: { 'x-mineradio-csrf': `${token}x` },
  });
  assert.throws(() => assertCsrf(wrong, { csrf: token }), (error) => error.code === 'CSRF_INVALID');
});

test('rate limiting rejects the request after the configured budget and resets on the next window', () => {
  let now = 5_000;
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000, clock: () => now });

  assert.equal(limiter.consume('origin|session').remaining, 1);
  assert.equal(limiter.consume('origin|session').remaining, 0);
  assert.throws(() => limiter.consume('origin|session'), (error) => error.code === 'RATE_LIMITED' && error.status === 429 && error.retryable === true);
  now = 6_001;
  assert.equal(limiter.consume('origin|session').remaining, 1);
});
