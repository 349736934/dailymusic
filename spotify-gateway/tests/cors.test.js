import assert from 'node:assert/strict';
import test from 'node:test';
import { createCorsPolicy } from '../src/cors.js';

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

test('CORS accepts only exact Origin or service-worker attestation, never conflicting values', () => {
  const cors = createCorsPolicy([ORIGIN]);
  assert.equal(cors.assertOrigin(new Request('https://gateway.test', { headers: { origin: ORIGIN } })), ORIGIN);
  assert.equal(cors.assertOrigin(new Request('https://gateway.test', { headers: { 'x-mineradio-extension-origin': ORIGIN } })), ORIGIN);
  assert.throws(() => cors.assertOrigin(new Request('https://gateway.test', { headers: { origin: 'https://attacker.example', 'x-mineradio-extension-origin': ORIGIN } })), /ORIGIN_FORBIDDEN/);
  assert.equal(cors.headers(ORIGIN).get('access-control-allow-credentials'), 'true');
});
