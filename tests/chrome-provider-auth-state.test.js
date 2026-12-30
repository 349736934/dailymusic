'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function create(provider = 'netease') {
  const window = {};
  const filename = path.join(__dirname, '../chrome-extension-src/providers/provider-auth-state.js');
  if (fs.existsSync(filename)) vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { window });
  assert.ok(window.MineRadioProviderAuthState, 'attempt-scoped authentication is missing');
  return window.MineRadioProviderAuthState.create(provider);
}

test('a QR attempt advances through phone confirmation and connected without changing identity', () => {
  const auth = create();
  assert.equal(auth.snapshot().phase, 'logged-out');
  const id = auth.createAttempt('requesting-login');
  for (const phase of ['qr-generating', 'qr-ready', 'waiting-for-scan', 'scanned', 'waiting-for-phone-confirmation', 'authorized', 'loading-profile', 'connected']) {
    assert.equal(auth.transition(id, phase), true, phase);
    assert.equal(auth.snapshot().phase, phase);
    assert.equal(auth.snapshot().attemptId, id);
  }
  assert.equal(auth.transition(id, 'waiting-for-scan'), false);
  assert.equal(auth.snapshot().phase, 'connected');
});

test('refresh and cancellation reject every stale response', () => {
  const auth = create();
  const oldId = auth.createAttempt('requesting-login');
  auth.transition(oldId, 'qr-generating');
  const nextId = auth.createAttempt('requesting-login');
  assert.notEqual(nextId, oldId);
  assert.equal(auth.transition(oldId, 'qr-ready'), false);
  assert.equal(auth.snapshot().phase, 'requesting-login');
  auth.cancel();
  assert.equal(auth.isCurrentAttempt(nextId), false);
  assert.equal(auth.transition(nextId, 'failed'), false);
  assert.equal(auth.snapshot().phase, 'logged-out');
});

test('session restoration and logout have explicit bounded transitions', () => {
  const auth = create();
  const id = auth.createAttempt('restoring-session');
  for (const phase of ['authorized', 'loading-profile', 'connected']) assert.equal(auth.transition(id, phase), true);
  const logoutId = auth.createAttempt('logging-out');
  assert.equal(auth.transition(logoutId, 'qr-ready'), false);
  assert.equal(auth.transition(logoutId, 'logged-out'), true);
  assert.equal(auth.transition(logoutId, 'connected'), false);
});

test('failed and expired attempts cannot return to polling or expose arbitrary state', () => {
  for (const terminal of ['failed', 'expired']) {
    const auth = create();
    const id = auth.createAttempt('requesting-login');
    auth.transition(id, 'qr-generating');
    assert.equal(auth.transition(id, terminal), true);
    assert.equal(auth.transition(id, 'waiting-for-scan'), false);
    assert.equal(auth.transition(id, 'authorized'), false);
    assert.equal(auth.transition(id, 'made-up-phase'), false);
    assert.deepEqual(Object.keys(auth.snapshot()).sort(), ['attemptId', 'phase', 'providerId']);
    assert.equal(Object.isFrozen(auth.snapshot()), true);
  }
});
