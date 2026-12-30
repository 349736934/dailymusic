import assert from 'node:assert/strict';
import test from 'node:test';
import { redact } from '../src/redaction.js';

test('logs redact OAuth, session, account, cookie, and bearer material', () => {
  const output = JSON.stringify(redact({
    authorization: 'Bearer access-secret', refreshToken: 'refresh-secret', codeVerifier: 'verifier-secret',
    cookie: '__Host-daily_music_spotify=session-secret', account: { displayName: '用户' }, safe: 'GET /api/spotify/profile',
  }));
  assert.doesNotMatch(output, /access-secret|refresh-secret|verifier-secret|session-secret|用户/);
  assert.match(output, /GET \/api\/spotify\/profile/);
});
