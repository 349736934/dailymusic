import assert from 'node:assert/strict';
import test from 'node:test';
import { redact } from '../src/redaction.js';

test('recursive log redaction removes credentials, session data, and personal account fields', () => {
  const redacted = redact({
    operation: 'profile',
    authorization: 'Bearer unit-auth-value',
    cookie: 'mineradio=value',
    appId: 'unit-app',
    privateKey: 'unit-key',
    nested: {
      sessionToken: 'unit-session', csrf: 'unit-csrf', nickname: 'A349 User', email: 'user@example.com',
    },
    safe: { requestId: 'req-42', status: 200 },
  });
  const serialized = JSON.stringify(redacted);

  for (const sensitive of ['unit-auth-value', 'mineradio=value', 'unit-app', 'unit-key', 'unit-session', 'unit-csrf', 'A349 User', 'user@example.com']) {
    assert.doesNotMatch(serialized, new RegExp(sensitive.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.equal(redacted.safe.requestId, 'req-42');
  assert.equal(redacted.safe.status, 200);
  assert.equal(redacted.authorization, '[REDACTED]');
});

