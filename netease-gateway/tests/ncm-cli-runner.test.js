import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createNcmCliRunner } from '../src/ncm-cli-runner.js';

const fixture = path.resolve('tests/fixtures/fake-ncm-cli.js');
const runtimeId = '11111111-1111-4111-8111-111111111111';

function harness(mode = 'ok', options = {}) {
  const stateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-cli-runner-'));
  const runtimePath = path.join(stateRoot, runtimeId);
  fs.mkdirSync(runtimePath, { mode: 0o700 });
  fs.writeFileSync(path.join(runtimePath, '.fake-ncm-mode'), mode);
  const runner = createNcmCliRunner({
    executable: fixture,
    stateRoot,
    timeoutMs: 1000,
    maxOutputBytes: 4096,
    ...options,
  });
  return {
    runner,
    stateRoot,
    cleanup() { fs.rmSync(stateRoot, { recursive: true, force: true }); },
  };
}

test('runs a fixed login command through a real child process and parses one JSON object', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const result = await subject.runner.run(runtimeId, 'loginStart');

  assert.equal(result.success, true);
  assert.equal(result.data.loginUrl, 'https://music.163.com/official-login?code=fixture');
});

test('writes only the validated deterministic device record inside one isolated runtime', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  await subject.runner.prepareDevice(runtimeId, {
    deviceId: 'ncmcli_0123456789abcdef01234567',
    createdAt: 1_800_000_000_000,
  });

  const devicePath = path.join(subject.stateRoot, runtimeId, '.netease_mcp_device.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(devicePath, 'utf8')), {
    deviceId: 'ncmcli_0123456789abcdef01234567',
    createdAt: 1_800_000_000_000,
  });
  assert.equal(fs.statSync(devicePath).mode & 0o777, 0o600);
});

test('captures the official one-time login key privately and awaits the resumed official worker in the foreground', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const started = await subject.runner.run(runtimeId, 'loginStart');
  const resumeStartedAt = Date.now();
  const resumed = await subject.runner.run(runtimeId, 'loginResume');

  assert.equal(started.success, true);
  assert.deepEqual(resumed, { success: true, message: 'fixture foreground authorization completed' });
  assert.doesNotMatch(JSON.stringify({ started, resumed }), /fixture-one-time-login-key/);
  assert.doesNotMatch(resumed.message, /detached/i);
  assert.ok(Date.now() - resumeStartedAt >= 60, 'the official nested worker must remain attached to the request');
});

test('bounds the foreground resume slice below the surrounding gateway request deadline', async (t) => {
  const subject = harness('resume-hang', { timeoutMs: 1000, resumeTimeoutMs: 40 });
  t.after(subject.cleanup);
  await subject.runner.run(runtimeId, 'loginStart');

  const startedAt = Date.now();
  await assert.rejects(
    subject.runner.run(runtimeId, 'loginResume'),
    (error) => error.code === 'CLI_TIMEOUT' && error.retryable === true,
  );
  assert.ok(Date.now() - startedAt < 500);
});

test('resume fails closed when no captured official one-time login key exists', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  await assert.rejects(subject.runner.run(runtimeId, 'loginResume'), (error) => error.code === 'CLI_STATE_INVALID');
});

test('rejects arbitrary operation names and attacker input before spawning', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  await assert.rejects(
    subject.runner.run(runtimeId, 'search', { query: 'x; touch /tmp/owned' }),
    (error) => error.code === 'CLI_COMMAND_INVALID',
  );
  assert.equal(fs.existsSync('/tmp/owned'), false);
});

test('bounds stdout and rejects malformed command output', async (t) => {
  const overflow = harness('overflow');
  const malformed = harness('malformed');
  t.after(overflow.cleanup);
  t.after(malformed.cleanup);

  await assert.rejects(overflow.runner.run(runtimeId, 'loginCheck'), (error) => error.code === 'CLI_OUTPUT_INVALID');
  await assert.rejects(malformed.runner.run(runtimeId, 'loginCheck'), (error) => error.code === 'CLI_OUTPUT_INVALID');
});

test('nonzero CLI exits expose only the fixed operation and numeric exit code', async (t) => {
  const subject = harness('failed');
  t.after(subject.cleanup);

  await assert.rejects(subject.runner.run(runtimeId, 'loginStart'), (error) => {
    assert.equal(error.code, 'CLI_FAILED');
    assert.equal(error.operation, 'loginStart');
    assert.equal(error.exitCode, 19);
    assert.equal(error.diagnostic, 'UNCLASSIFIED');
    assert.doesNotMatch(JSON.stringify(error), /private diagnostic output|--background/i);
    return true;
  });
});

test('CLI failure diagnostics classify runtime errors without retaining stderr', async (t) => {
  const subject = harness('failed-module');
  t.after(subject.cleanup);

  await assert.rejects(subject.runner.run(runtimeId, 'configureAppId', { appId: 'unit-app-id' }), (error) => {
    assert.equal(error.diagnostic, 'RUNTIME_MODULE_MISSING');
    assert.doesNotMatch(JSON.stringify(error), /private-package-name/i);
    return true;
  });
});

test('terminates a hanging command at the configured deadline', async (t) => {
  const subject = harness('hang', { timeoutMs: 40 });
  t.after(subject.cleanup);

  const startedAt = Date.now();
  await assert.rejects(subject.runner.run(runtimeId, 'loginCheck'), (error) => error.code === 'CLI_TIMEOUT' && error.retryable === true);
  assert.ok(Date.now() - startedAt < 1000);
});

test('an abort signal terminates the child without waiting for its deadline', async (t) => {
  const subject = harness('hang', { timeoutMs: 2000 });
  t.after(subject.cleanup);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 20);

  await assert.rejects(
    subject.runner.run(runtimeId, 'loginCheck', { signal: controller.signal }),
    (error) => error.code === 'CLI_ABORTED',
  );
});

test('private-key configuration discards child output and never leaks the supplied value', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);
  const privateKey = 'fixture-private-material-never-returned';

  const result = await subject.runner.run(runtimeId, 'configurePrivateKey', { privateKey });

  assert.deepEqual(result, { success: true });
  assert.doesNotMatch(JSON.stringify(result), new RegExp(privateKey));
});

test('configuration verification and binary version checks never return configured values', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const appId = await subject.runner.run(runtimeId, 'verifyConfigAppId');
  const privateKey = await subject.runner.run(runtimeId, 'verifyConfigPrivateKey');
  const version = await subject.runner.run(runtimeId, 'inspectVersion');

  assert.deepEqual(appId, { success: true });
  assert.deepEqual(privateKey, { success: true });
  assert.deepEqual(version, { text: '0.1.7' });
  assert.doesNotMatch(JSON.stringify({ appId, privateKey, version }), /fixture-secret/);
});

test('traced command discovery returns only bounded network classifications', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const result = await subject.runner.run(runtimeId, 'inspectCommandsTrace');

  assert.match(result.text, /^search song --keyword/);
  assert.deepEqual(result.networkTrace, { version: 1, events: [] });
  assert.deepEqual(Object.keys(result).sort(), ['networkTrace', 'text']);
  assert.equal(fs.readdirSync(path.join(subject.stateRoot, runtimeId)).some((name) => name.startsWith('.contract-trace-')), false);
});

test('zero exit with the pinned CLI missing-config marker cannot claim configured credentials', async (t) => {
  const subject = harness('missing-config');
  t.after(subject.cleanup);
  assert.deepEqual(await subject.runner.run(runtimeId, 'verifyConfigAppId'), { success: false });
  assert.deepEqual(await subject.runner.run(runtimeId, 'verifyConfigPrivateKey'), { success: false });
});

test('runs the fixed official command-tree inspection as bounded plain text', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const result = await subject.runner.run(runtimeId, 'inspectCommands');

  assert.match(result.text, /^search song --keyword/);
  assert.match(result.text, /playlist list/);
  assert.equal(Object.keys(result).length, 1);
});

test('runs only fixed root and observed-command help inspections', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  const root = await subject.runner.run(runtimeId, 'inspectRootHelp');
  const search = await subject.runner.run(runtimeId, 'inspectCommandHelp', { commandName: 'search' });

  assert.match(root.text, /^Usage: ncm-cli/);
  assert.match(search.text, /^Usage: ncm-cli search song/);
  await assert.rejects(
    subject.runner.run(runtimeId, 'inspectCommandHelp', { commandName: 'search;env' }),
    (error) => error.code === 'CLI_COMMAND_INVALID',
  );
  await assert.rejects(
    subject.runner.run(runtimeId, 'inspectCommandHelp', { commandName: 'unknown' }),
    (error) => error.code === 'CLI_COMMAND_INVALID',
  );
});

test('runtime IDs are bounded opaque UUIDs and cannot traverse the state root', async (t) => {
  const subject = harness();
  t.after(subject.cleanup);

  await assert.rejects(subject.runner.run('../../other', 'loginCheck'), (error) => error.code === 'CLI_RUNTIME_INVALID');
});
