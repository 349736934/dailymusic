import assert from 'node:assert/strict';
import test from 'node:test';
import { createEncryptedSessionStore, createMemorySessionBackend } from '../src/sessions.js';

test('sessions are per-user, encrypted at rest, expire, and delete on logout', async () => {
  let now = 1000;
  const backend = createMemorySessionBackend();
  const sessions = createEncryptedSessionStore({
    secret: 'unit-test-session-encryption-key-at-least-32-bytes', backend, clock: () => now,
  });
  const first = await sessions.create({ csrf: 'csrf-a', accessToken: 'access-a', refreshToken: 'refresh-a' }, 2000);
  const second = await sessions.create({ csrf: 'csrf-b', accessToken: 'access-b' }, 3000);
  assert.notEqual(first, second);
  assert.deepEqual(await sessions.read(first), { csrf: 'csrf-a', accessToken: 'access-a', refreshToken: 'refresh-a' });
  assert.doesNotMatch(backend.inspect(first), /access-a|refresh-a|csrf-a/);
  await sessions.delete(first);
  assert.equal(await sessions.read(first), null);
  now = 4000;
  assert.equal(await sessions.read(second), null);
});
