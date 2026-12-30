import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createNcmCliState } from '../src/ncm-cli-state.js';
import { createNcmCliTransport } from '../src/ncm-cli-transport.js';

const runtimeId = '11111111-1111-4111-8111-111111111111';
const appId = 'unit-app-id';
const privateKey = 'unit-private-material';

function harness(responses = {}, transportOptions = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-cli-transport-'));
  const root = path.join(parent, 'sessions');
  const state = createNcmCliState({ root, randomUUID: () => runtimeId });
  const calls = [];
  const runner = {
    async prepareDevice(id, input = {}) {
      calls.push({ id, operation: 'prepareDevice', input });
      return { prepared: true };
    },
    async run(id, operation, input = {}) {
      calls.push({ id, operation, input });
      const value = responses[operation];
      if (value instanceof Error) throw value;
      if (typeof value === 'function') return value({ id, operation, input });
      if (value !== undefined) return value;
      return { success: true };
    },
  };
  const transport = createNcmCliTransport({
    runner,
    state,
    appId,
    privateKey,
    clock: () => 1_800_000_000_000,
    qrEncoder: async (url) => `data:image/png;base64,${Buffer.from(url).toString('base64')}`,
    ...transportOptions,
  });
  return {
    calls,
    parent,
    state,
    transport,
    cleanup() { fs.rmSync(parent, { recursive: true, force: true }); },
  };
}

test('starts official login in one isolated runtime and returns the validated official authorization URL', async (t) => {
  const subject = harness({
    loginStart: {
      success: true,
      result: {
        nested: { authorization: 'https://music.163.com/login?code=fixture-code' },
        documentation: 'https://developer.example.invalid/ncm-cli',
      },
    },
  });
  t.after(subject.cleanup);

  const result = await subject.transport.startAuth({ locale: 'en-US' });

  assert.equal(result.authorizationId, runtimeId);
  assert.match(result.qrImageDataUrl, /^data:image\/png;base64,/);
  assert.equal(result.authorizationUrl, 'https://music.163.com/login?code=fixture-code');
  assert.equal(result.expiresAt, 1_800_000_600_000);
  assert.deepEqual(subject.calls.map((call) => call.operation), ['configureAppId', 'configurePrivateKey', 'loginStart']);
  assert.equal(subject.calls[0].input.appId, appId);
  assert.equal(subject.calls[1].input.privateKey, privateKey);
  assert.equal(JSON.stringify(result).includes(privateKey), false);
  assert.equal(JSON.stringify(result).includes('unit-private-material'), false);
});

test('prepares one server-derived device identity before starting an installation-scoped login', async (t) => {
  const subject = harness({
    loginStart: { success: true, data: { url: 'https://163cn.tv/fixture-code' } },
  }, {
    deviceIdForInstallation(token) {
      assert.equal(token, 'A'.repeat(43));
      return 'ncmcli_0123456789abcdef01234567';
    },
  });
  t.after(subject.cleanup);

  await subject.transport.startAuth({ locale: 'en-US', installationToken: 'A'.repeat(43) });

  assert.deepEqual(subject.calls.map((call) => call.operation), [
    'prepareDevice', 'configureAppId', 'configurePrivateKey', 'loginStart',
  ]);
  assert.deepEqual(subject.calls[0].input, {
    deviceId: 'ncmcli_0123456789abcdef01234567',
    createdAt: 1_800_000_000_000,
  });
  assert.doesNotMatch(JSON.stringify(subject.calls), /A{20}/);
});

test('accepts one unique exact Cloud Village short URL even when the CLI repeats it', async (t) => {
  const subject = harness({
    loginStart: {
      success: true,
      data: {
        url: 'https://163cn.tv/fixture-code',
        message: 'Scan https://163cn.tv/fixture-code',
      },
    },
  });
  t.after(subject.cleanup);

  const result = await subject.transport.startAuth({ locale: 'en-US' });
  assert.match(result.qrImageDataUrl, /^data:image\/png;base64,/);
  assert.equal(result.authorizationUrl, 'https://163cn.tv/fixture-code');
});

test('rejects missing, ambiguous, insecure, foreign, or controlled authorization URLs and removes the runtime', async (t) => {
  const cases = [
    { success: true, data: {} },
    { success: true, data: ['https://music.163.com/a', 'https://music.163.com/b'] },
    { success: true, data: { url: 'http://music.163.com/login' } },
    { success: true, data: { url: 'https://example.com/login' } },
    { success: true, data: { url: 'https://music.163.com/login%0Avalue' } },
  ];

  for (const response of cases) {
    const subject = harness({ loginStart: response });
    t.after(subject.cleanup);
    await assert.rejects(subject.transport.startAuth({ locale: 'zh-CN' }), (error) => error.code === 'AUTHORIZATION_INVALID');
    assert.equal(subject.state.exists(runtimeId), false);
  }
});

test('authorization URL failures expose only bounded fixed domain classes', async (t) => {
  const subject = harness({
    loginStart: {
      success: true,
      data: {
        documentation: 'https://docs.example.invalid/login',
        asset: 'https://p1.music.126.net/qr.png',
      },
    },
  });
  t.after(subject.cleanup);

  await assert.rejects(subject.transport.startAuth({ locale: 'en-US' }), (error) => {
    assert.equal(error.code, 'AUTHORIZATION_INVALID');
    assert.equal(error.urlCount, 2);
    assert.deepEqual(error.urlClasses, ['EXTERNAL', 'NETEASE_126']);
    assert.deepEqual(error.urlSuffixes, ['126.net', 'example.invalid']);
    assert.doesNotMatch(JSON.stringify(error), /docs\.example|p1\.music|qr\.png/);
    return true;
  });
});

test('maps only evidence-supported login states', async (t) => {
  const cases = [
    [{ success: false, message: '未登录，请执行登录' }, 'pending'],
    [{ success: false, message: '二维码已扫码，请在 App 中确认' }, 'scanned'],
    [{ success: false, message: '二维码已过期' }, 'expired'],
    [{ success: false, message: '用户拒绝授权' }, 'failed'],
  ];

  for (const [loginCheck, expected] of cases) {
    const subject = harness({ loginCheck });
    t.after(subject.cleanup);
    subject.state.create();
    const result = await subject.transport.checkAuth({ authorizationId: runtimeId });
    assert.equal(result.status, expected);
    assert.equal(result.account, undefined);
    assert.equal(result.authorization, undefined);
  }
});

test('authorized checks expose only safe account fields and one opaque runtime reference', async (t) => {
  const subject = harness({
    loginCheck: {
      success: true,
      data: {
        profile: { userId: 42, nickname: '用户昵称', avatarUrl: 'https://p1.music.126.net/avatar.jpg', phone: 'not-returned' },
        accessToken: 'not-returned-token',
      },
    },
  });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.checkAuth({ authorizationId: runtimeId });

  assert.deepEqual(result, {
    status: 'authorized',
    account: {
      providerId: 'netease',
      id: '42',
      displayName: '用户昵称',
      avatarUrl: 'https://p1.music.126.net/avatar.jpg',
      authenticated: true,
    },
    authorization: { runtimeId, expiresAt: 1_800_086_400_000 },
  });
  assert.doesNotMatch(JSON.stringify(result), /not-returned|accessToken|phone/);
});

test('a pending serverless check resumes the official QR worker and then verifies the persisted account', async (t) => {
  let checks = 0;
  const subject = harness({
    loginCheck() {
      checks += 1;
      if (checks === 1) return { success: false, message: '未登录' };
      return {
        success: true,
        data: { profile: { userId: 42, nickname: '恢复后的用户', avatarUrl: 'https://p1.music.126.net/avatar.jpg' } },
      };
    },
    loginResume: { success: true, message: '登录成功' },
  });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.checkAuth({ authorizationId: runtimeId });

  assert.equal(result.status, 'authorized');
  assert.equal(result.account.displayName, '恢复后的用户');
  assert.deepEqual(subject.calls.map((call) => call.operation), ['loginCheck', 'loginResume', 'loginCheck']);
});

test('a still-running official QR worker remains pending without losing its encrypted state', async (t) => {
  const timeout = Object.assign(new Error('worker still waiting'), { code: 'CLI_TIMEOUT', retryable: true });
  const subject = harness({
    loginCheck: { success: false, message: '未登录' },
    loginResume: timeout,
  });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.checkAuth({ authorizationId: runtimeId });

  assert.deepEqual(result, { status: 'pending' });
  assert.equal(subject.state.exists(runtimeId), true);
});

test('authorization succeeds without fabricating a profile when the CLI provides none', async (t) => {
  const subject = harness({ loginCheck: { success: true, message: '已登录' } });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.checkAuth({ authorizationId: runtimeId });

  assert.equal(result.status, 'authorized');
  assert.equal(result.account, null);
  assert.deepEqual(result.authorization, { runtimeId, expiresAt: 1_800_086_400_000 });
});

test('authenticated command inspection returns a bounded contract without raw help text', async (t) => {
  const subject = harness({
    inspectCommands: {
      text: 'search song --keyword <text>  Search songs\n  --limit <number>  Page size\nplaylist list  List playlists\n',
    },
  });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.inspectOfficialContract({ authorization: { runtimeId } });

  assert.deepEqual(result.commandNames, ['search', 'playlist']);
  assert.equal(result.capabilities.search, false);
  assert.equal(result.capabilities.playlists, false);
  assert.equal('lines' in result, false);
  assert.deepEqual(subject.calls.map((call) => call.operation), [
    'inspectCommands',
    'inspectRootHelp',
    'inspectCommandHelp',
    'inspectCommandHelp',
  ]);
  assert.equal(JSON.stringify(result).includes(privateKey), false);
});

test('authenticated content inspection reads fixed help and returns conservative capabilities', async (t) => {
  const subject = harness({
    inspectCommands: {
      text: 'search  Search official content\nplaylist  Manage account playlists\nrecommend  Daily recommendations\n',
    },
    inspectRootHelp: { text: 'Usage: ncm-cli <command>\n' },
    inspectCommandHelp({ input }) {
      const help = {
        search: 'Usage: ncm-cli search song --keyword <text> --output json',
        playlist: 'Usage: ncm-cli playlist list --limit <number> --offset <number> --output json',
        recommend: 'Usage: ncm-cli recommend daily --output json',
      };
      return { text: help[input.commandName] };
    },
  });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.inspectOfficialContract({ authorization: { runtimeId } });

  assert.equal(result.capabilities.search, true);
  assert.equal(result.capabilities.playlists, true);
  assert.equal(result.capabilities.recommendations, true);
  assert.equal(result.capabilities.playback, false);
  assert.deepEqual(subject.calls.map((call) => call.operation), [
    'inspectCommands',
    'inspectRootHelp',
    'inspectCommandHelp',
    'inspectCommandHelp',
    'inspectCommandHelp',
  ]);
  assert.deepEqual(subject.calls.slice(2).map((call) => call.input.commandName), ['search', 'playlist', 'recommend']);
  assert.equal('helpTextByCommand' in result, false);
  assert.equal('rootHelp' in result, false);
});

test('contract reconciliation verifies the exact CLI, restored configuration, login, command tree, and safe discovery trace', async (t) => {
  const subject = harness({
    verifyConfigAppId: { success: true },
    verifyConfigPrivateKey: { success: true },
    loginCheck: { success: true, data: { profile: { userId: '42' }, accessToken: 'must-not-return' } },
    inspectVersion: { text: '0.1.7' },
    inspectCommandsTrace: {
      text: 'search  Search official content\n  song  Search songs\nplaylist  Manage account playlists\n',
      networkTrace: {
        version: 1,
        events: [{ transport: 'fetch', hostClass: 'NETEASE_163', method: 'POST', outcome: 'HTTP_2XX' }],
      },
    },
    inspectRootHelp: { text: 'Usage: ncm-cli <command>\n' },
    inspectCommandHelp({ input }) {
      const help = {
        search: 'Usage: ncm-cli search song --keyword <text> --output json',
        playlist: 'Usage: ncm-cli playlist list --limit <number> --offset <number> --output json',
      };
      return { text: help[input.commandName] };
    },
  }, {
    runtimeIdentity: {
      packageName: '@music163/ncm-cli',
      packageVersion: '0.1.7',
      packageBinMatch: true,
      invocation: 'absolute-package-bin',
      nodeVersion: 'v24.1.0',
      pathLookupFound: false,
      pathLookupMatchesPackageBin: false,
    },
  });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.inspectOfficialContract({ authorization: { runtimeId } });

  assert.deepEqual(result.commandNames, ['search', 'playlist']);
  assert.equal('lines' in result, false, 'diagnostics must not restore raw CLI output in the public contract');
  assert.deepEqual(result.reconciliation, {
    executable: {
      packageName: '@music163/ncm-cli',
      packageVersion: '0.1.7',
      reportedVersion: '0.1.7',
      packageBinMatch: true,
      invocation: 'absolute-package-bin',
      nodeVersion: 'v24.1.0',
      pathLookupFound: false,
      pathLookupMatchesPackageBin: false,
    },
    configuration: { appIdConfigured: true, privateKeyConfigured: true },
    authenticated: true,
    dynamicDiscovery: {
      networkTrace: {
        version: 1,
        events: [{ transport: 'fetch', hostClass: 'NETEASE_163', method: 'POST', outcome: 'HTTP_2XX' }],
      },
    },
  });
  assert.deepEqual(subject.calls.map((call) => call.operation), [
    'verifyConfigAppId',
    'verifyConfigPrivateKey',
    'loginCheck',
    'inspectVersion',
    'inspectCommandsTrace',
    'inspectRootHelp',
    'inspectCommandHelp',
    'inspectCommandHelp',
  ]);
  assert.doesNotMatch(JSON.stringify(result), /must-not-return|unit-private-material|unit-app-id/);
});

test('reconciliation rejects a signed-out restored CLI before command discovery', async (t) => {
  const subject = harness({ loginCheck: { success: false }, verifyConfigAppId: { success: true }, verifyConfigPrivateKey: { success: true } }, { runtimeIdentity: { packageName: '@music163/ncm-cli' } });
  t.after(subject.cleanup);
  subject.state.create();
  await assert.rejects(subject.transport.inspectOfficialContract({ authorization: { runtimeId } }), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(subject.calls.some((call) => call.operation === 'inspectCommandsTrace'), false);
});

test('logout invokes the official command for one runtime then removes only that runtime', async (t) => {
  const subject = harness({ logout: { success: true, message: '已退出登录' } });
  t.after(subject.cleanup);
  subject.state.create();

  const result = await subject.transport.logout({ authorization: { runtimeId } });

  assert.deepEqual(result, { authenticated: false });
  assert.equal(subject.state.exists(runtimeId), false);
  assert.equal(subject.calls.at(-1).operation, 'logout');
});

test('failed setup removes its runtime and never includes credentials in the error', async (t) => {
  const subject = harness({ loginStart: { success: false, message: privateKey } });
  t.after(subject.cleanup);

  await assert.rejects(subject.transport.startAuth({ locale: 'en-US' }), (error) => {
    assert.equal(error.code, 'AUTHORIZATION_FAILED');
    assert.doesNotMatch(String(error), new RegExp(privateKey));
    return true;
  });
  assert.equal(subject.state.exists(runtimeId), false);
});
