import assert from 'node:assert/strict';
import test from 'node:test';

import { createVercelHandler } from '../src/vercel-adapter.js';

function responseDouble() {
  const headers = new Map();
  return {
    headers,
    statusCode: 200,
    body: null,
    setHeader(name, value) { headers.set(String(name).toLowerCase(), value); },
    status(value) { this.statusCode = value; return this; },
    end(value) { this.body = value == null ? Buffer.alloc(0) : Buffer.from(value); return this; },
  };
}

test('Vercel adapter preserves the rewritten path, origin headers, JSON body, status, and cookies', async () => {
  const requests = [];
  const gateway = {
    async handle(request) {
      requests.push(request);
      const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'x-gateway-test': 'ok' });
      headers.append('set-cookie', 'first=one; Secure; HttpOnly');
      headers.append('set-cookie', 'second=two; Secure; HttpOnly');
      return new Response(JSON.stringify({ path: new URL(request.url).pathname, body: await request.json() }), {
        status: 201,
        headers,
      });
    },
  };
  const handler = createVercelHandler(gateway);
  const response = responseDouble();

  await handler({
    method: 'POST',
    url: '/api/gateway?path=%2Fapi%2Fnetease%2Fauth%2Fstart',
    query: { path: '/api/netease/auth/start' },
    headers: {
      host: 'mineradio-netease-gateway.vercel.app',
      origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
      'content-type': 'application/json',
      'x-forwarded-proto': 'https',
    },
    body: { locale: 'en-US' },
  }, response);

  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0].url).pathname, '/api/netease/auth/start');
  assert.equal(requests[0].headers.get('origin'), 'chrome-extension://abcdefghijklmnopabcdefghijklmnop');
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers.get('x-gateway-test'), 'ok');
  assert.deepEqual(response.headers.get('set-cookie'), [
    'first=one; Secure; HttpOnly',
    'second=two; Secure; HttpOnly',
  ]);
  assert.deepEqual(JSON.parse(response.body.toString('utf8')), {
    path: '/api/netease/auth/start',
    body: { locale: 'en-US' },
  });
});

test('Vercel adapter bounds parsed and binary request bodies before invoking the gateway', async () => {
  let calls = 0;
  const handler = createVercelHandler({ async handle() { calls += 1; return new Response('{}'); } });
  for (const body of [Buffer.alloc(16 * 1024 + 1), { payload: 'x'.repeat(16 * 1024) }]) {
    const response = responseDouble();
    await handler({
      method: 'POST',
      url: '/api/gateway?path=%2Fapi%2Fnetease%2Fauth%2Fstart',
      query: { path: '/api/netease/auth/start' },
      headers: { host: 'gateway.test', 'content-type': 'application/json' },
      body,
    }, response);
    assert.equal(response.statusCode, 413);
    assert.deepEqual(JSON.parse(response.body.toString('utf8')), {
      ok: false,
      error: { code: 'REQUEST_TOO_LARGE', message: 'The request body is too large', retryable: false },
    });
  }
  assert.equal(calls, 0);
});

test('Vercel adapter accepts path arrays but never interprets an absolute URL as an upstream target', async () => {
  const paths = [];
  const handler = createVercelHandler({
    async handle(request) {
      paths.push(new URL(request.url).pathname);
      return new Response(null, { status: 204 });
    },
  });
  for (const pathValue of [['api', 'netease', 'session'], 'https://attacker.example/private']) {
    const response = responseDouble();
    await handler({ method: 'GET', url: '/api/gateway', query: { path: pathValue }, headers: { host: 'gateway.test' } }, response);
    assert.equal(response.statusCode, 204);
  }
  assert.deepEqual(paths, ['/api/netease/session', '/https://attacker.example/private']);
});
