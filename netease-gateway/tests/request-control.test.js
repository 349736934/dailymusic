import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequestController } from '../src/request-control.js';

test('identical concurrent idempotent reads share one in-flight operation', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const controller = createRequestController({ sleep: async () => {} });
  const operation = async () => { calls += 1; await gate; return { ok: true }; };

  const first = controller.run('search|same', operation, { idempotent: true, timeoutMs: 1000 });
  const second = controller.run('search|same', operation, { idempotent: true, timeoutMs: 1000 });
  assert.equal(calls, 1);
  release();
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(await second, { ok: true });
  assert.equal(calls, 1);
});

test('idempotent reads retry only retryable upstream failures with bounded backoff', async () => {
  let attempts = 0;
  const sleeps = [];
  const controller = createRequestController({ sleep: async (ms) => { sleeps.push(ms); } });
  const result = await controller.run('profile', async () => {
    attempts += 1;
    if (attempts < 3) throw Object.assign(new Error('temporary'), { status: 503 });
    return 'ready';
  }, { idempotent: true, maxRetries: 2, baseDelayMs: 25, timeoutMs: 1000 });

  assert.equal(result, 'ready');
  assert.equal(attempts, 3);
  assert.deepEqual(sleeps, [25, 50]);
});

test('state-changing operations never retry automatically', async () => {
  let attempts = 0;
  const controller = createRequestController({ sleep: async () => {} });

  await assert.rejects(controller.run('auth-start', async () => {
    attempts += 1;
    throw Object.assign(new Error('temporary'), { status: 503 });
  }, { idempotent: false, maxRetries: 2, timeoutMs: 1000 }));
  assert.equal(attempts, 1);
});

test('request deadlines abort slow operations and return a retryable 504 error', async () => {
  const controller = createRequestController({ sleep: async () => {} });
  let aborted = false;

  await assert.rejects(controller.run('slow', ({ signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }, { once: true });
  }), { idempotent: false, timeoutMs: 10 }), (error) => error.code === 'UPSTREAM_TIMEOUT' && error.status === 504 && error.retryable === true);
  assert.equal(aborted, true);
});

