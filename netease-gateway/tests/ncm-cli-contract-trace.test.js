import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import contractTrace from '../src/ncm-cli-contract-trace.cjs';

const preload = path.resolve('src/ncm-cli-contract-trace.cjs');

test('trace normalization drops arbitrary fields and invalid enums and bounds event count', () => {
  const event = { transport: 'fetch', hostClass: 'NETEASE_163', method: 'POST', outcome: 'HTTP_2XX', url: 'https://secret.invalid', token: 'secret' };
  const trace = contractTrace.normalizeTrace({ events: [...Array(40).fill(event), { ...event, method: 'secret' }] });
  assert.equal(trace.events.length, 32);
  assert.doesNotMatch(JSON.stringify(trace), /secret|token|url/);
  assert.equal(contractTrace.normalizeTrace({ events: [{ ...event, hostClass: 'raw-private-host' }] }).events.length, 0);
});

function runNode(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`child failed (${code}): ${stderr}`)));
  });
}

test('contract trace records network outcome without URLs, paths, headers, or query values', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-contract-trace-'));
  const destination = path.join(parent, 'trace.json');
  const server = http.createServer((_request, response) => response.writeHead(204).end());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const port = server.address().port;

  await runNode(['-e', `fetch('http://127.0.0.1:${port}/private-path?token=must-not-return', { headers: { authorization: 'must-not-return' } }).then(() => {})`], {
    ...process.env,
    NODE_OPTIONS: `--require=${preload}`,
    MINERADIO_NCM_DIAGNOSTIC_PATH: destination,
    MINERADIO_NCM_DIAGNOSTIC_ROLE: 'contract',
  });

  const trace = JSON.parse(fs.readFileSync(destination, 'utf8'));
  assert.deepEqual(trace, {
    version: 1,
    events: [{ transport: 'fetch', hostClass: 'LOOPBACK', method: 'GET', outcome: 'HTTP_2XX' }],
  });
  assert.doesNotMatch(JSON.stringify(trace), /private-path|must-not-return|authorization|token|127\.0\.0\.1/);
});
