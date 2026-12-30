import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

test('Vercel routes both documented health endpoints through the gateway function', () => {
  const rewrites = new Map(config.rewrites.map(({ source, destination }) => [source, destination]));
  assert.equal(rewrites.get('/health'), '/api/gateway?path=/health');
  assert.equal(rewrites.get('/api/health'), '/api/gateway?path=/api/health');
});

test('Vercel explicitly bundles the official CLI and the serverless QR resume preload', () => {
  const includeFiles = String(config.functions['api/gateway.js'].includeFiles || '');
  assert.match(includeFiles, /node_modules\/\*\*/);
  assert.match(includeFiles, /src\/ncm-cli-login-capture\.cjs/);
  assert.match(includeFiles, /src\/ncm-cli-contract-trace\.cjs/);
});
