import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createNcmCliState } from '../src/ncm-cli-state.js';

const firstId = '11111111-1111-4111-8111-111111111111';
const secondId = '22222222-2222-4222-8222-222222222222';

function harness(ids = [firstId, secondId]) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-cli-state-'));
  const root = path.join(parent, 'sessions');
  let index = 0;
  const state = createNcmCliState({ root, randomUUID: () => ids[index++] });
  return {
    parent,
    root,
    state,
    cleanup() { fs.rmSync(parent, { recursive: true, force: true }); },
  };
}

test('creates distinct owner-only session homes beneath one owner-only root', (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const first = subject.state.create();
  const second = subject.state.create();

  assert.equal(first.runtimeId, firstId);
  assert.equal(second.runtimeId, secondId);
  assert.equal(path.dirname(first.path), subject.root);
  assert.equal(path.dirname(second.path), subject.root);
  assert.notEqual(first.path, second.path);
  assert.equal(fs.statSync(subject.root).mode & 0o777, 0o700);
  assert.equal(fs.statSync(first.path).mode & 0o777, 0o700);
  assert.equal(fs.statSync(second.path).mode & 0o777, 0o700);
});

test('resolves an existing runtime after constructing a fresh state store', (t) => {
  const subject = harness();
  t.after(subject.cleanup);
  const created = subject.state.create();
  fs.writeFileSync(path.join(created.path, 'marker'), 'kept');

  const restarted = createNcmCliState({ root: subject.root });

  assert.equal(restarted.exists(firstId), true);
  assert.equal(restarted.resolve(firstId), created.path);
  assert.equal(fs.readFileSync(path.join(restarted.resolve(firstId), 'marker'), 'utf8'), 'kept');
});

test('persistent state implements the portable prepare and checkpoint contract without rewriting files', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);
  const created = subject.state.create();
  const marker = path.join(created.path, 'marker');
  fs.writeFileSync(marker, 'persistent-state');
  const before = fs.statSync(marker).mtimeMs;

  assert.equal(await subject.state.prepare(firstId), true);
  assert.deepEqual(await subject.state.checkpoint(firstId, { expiresAt: 1_888_888_888_000 }), {
    runtimeId: firstId,
    expiresAt: 1_888_888_888_000,
  });
  assert.equal(fs.readFileSync(marker, 'utf8'), 'persistent-state');
  assert.equal(fs.statSync(marker).mtimeMs, before);
  assert.equal(await subject.state.prepare(secondId), false);
  await assert.rejects(
    subject.state.checkpoint(secondId, { expiresAt: 1_888_888_888_000 }),
    (error) => error?.code === 'CLI_STATE_INVALID',
  );
});

test('rejects relative, root-like, traversal, and control-character targets', (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-cli-invalid-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));

  assert.throws(() => createNcmCliState({ root: 'relative' }), (error) => error.code === 'CLI_CONFIG_INVALID');
  assert.throws(() => createNcmCliState({ root: path.parse(parent).root }), (error) => error.code === 'CLI_CONFIG_INVALID');
  const state = createNcmCliState({ root: path.join(parent, 'sessions') });
  for (const value of ['../../outside', `${firstId}\n`, '', '11111111-1111-1111-1111-111111111111']) {
    assert.throws(() => state.resolve(value), (error) => error.code === 'CLI_RUNTIME_INVALID');
  }
});

test('removes exactly one validated runtime and preserves its sibling', (t) => {
  const subject = harness();
  t.after(subject.cleanup);
  const first = subject.state.create();
  const second = subject.state.create();
  fs.writeFileSync(path.join(first.path, 'first'), 'first');
  fs.writeFileSync(path.join(second.path, 'second'), 'second');

  assert.equal(subject.state.remove(first.runtimeId), true);

  assert.equal(fs.existsSync(first.path), false);
  assert.equal(fs.readFileSync(path.join(second.path, 'second'), 'utf8'), 'second');
  assert.equal(subject.state.remove(first.runtimeId), false);
});

test('prunes only expired UUID session directories and leaves active or unrelated entries', (t) => {
  const now = Date.now();
  const subject = harness();
  t.after(subject.cleanup);
  const expired = subject.state.create();
  const active = subject.state.create();
  const unrelated = path.join(subject.root, 'operator-note');
  fs.writeFileSync(unrelated, 'preserve');
  fs.utimesSync(expired.path, new Date(now - 20_000), new Date(now - 20_000));
  fs.utimesSync(active.path, new Date(now - 100), new Date(now - 100));

  const removed = subject.state.pruneExpired(10_000, now);

  assert.deepEqual(removed, [expired.runtimeId]);
  assert.equal(fs.existsSync(expired.path), false);
  assert.equal(fs.existsSync(active.path), true);
  assert.equal(fs.readFileSync(unrelated, 'utf8'), 'preserve');
});
