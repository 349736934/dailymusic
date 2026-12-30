import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const enabled = process.env.MINERADIO_RUN_VERCEL_BUNDLE_QA === '1';

test('the built Vercel function can execute the pinned CLI from an isolated home', { skip: !enabled }, (t) => {
  const source = path.resolve('.vercel/output/functions/api/gateway.func');
  assert.equal(fs.existsSync(source), true, 'run `vercel build --prod` before bundle QA');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-vercel-bundle-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bundle = path.join(root, 'gateway.func');
  const home = path.join(root, 'home');
  fs.cpSync(source, bundle, { recursive: true });
  fs.mkdirSync(home, { mode: 0o700 });
  const executable = path.join(bundle, 'node_modules/@music163/ncm-cli/dist/index.js');
  const loginCapturePreload = path.join(bundle, 'src/ncm-cli-login-capture.cjs');

  assert.equal(fs.existsSync(loginCapturePreload), true, 'the serverless QR resume preload must be bundled');

  const result = spawnSync(executable, ['config', 'set', 'appId', 'bundle-qa-app-id'], {
    cwd: home,
    encoding: 'utf8',
    env: {
      HOME: home,
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      NODE_ENV: 'production',
      PATH: String(process.env.PATH || ''),
    },
    timeout: 10_000,
  });

  assert.equal(result.status, 0, String(result.stderr || result.stdout || '').slice(0, 500));
  assert.match(result.stdout, /appId/);
  assert.doesNotMatch(JSON.stringify(result), /privateKey|bundle-qa-private/i);
});
