'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

const moduleUrl = pathToFileURL(path.resolve(__dirname, '../chrome-extension-src/captions/backend-fallback.mjs')).href;

test('a recoverable WebGPU runtime failure retries the full job once on WASM', async () => {
  const { runWithBackendFallback } = await import(moduleUrl);
  const calls = [];
  const fallbacks = [];
  const result = await runWithBackendFallback({
    async run(device) {
      calls.push(device);
      if (device === 'webgpu') throw new Error('WebGPU device lost');
      return 'wasm-result';
    },
    onFallback(details) { fallbacks.push(details); },
  });
  assert.equal(result, 'wasm-result');
  assert.deepEqual(calls, ['webgpu', 'wasm']);
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].from, 'webgpu');
  assert.equal(fallbacks[0].to, 'wasm');
});

test('cancellation and WASM failures do not loop or retry', async () => {
  const { runWithBackendFallback } = await import(moduleUrl);
  const cancelled = Object.assign(new Error('cancelled'), { name: 'AbortError' });
  let cancelCalls = 0;
  await assert.rejects(runWithBackendFallback({ async run() { cancelCalls += 1; throw cancelled; } }), /cancelled/);
  assert.equal(cancelCalls, 1);

  const calls = [];
  await assert.rejects(runWithBackendFallback({
    primaryDevice: 'wasm',
    async run(device) { calls.push(device); throw new Error('wasm failed'); },
  }), /wasm failed/);
  assert.deepEqual(calls, ['wasm']);
});
