import QRCode from 'qrcode';
import { GatewayError, gatewayError } from './errors.js';
import { inspectableOfficialContentCommands, parseOfficialContentContract } from './ncm-cli-content-contract.js';
import contractTrace from './ncm-cli-contract-trace.cjs';

const AUTH_DURATION_MS = 10 * 60_000;
const SESSION_DURATION_MS = 24 * 60 * 60_000;
const URL_PATTERN = /https:\/\/[^\s"'<>\\]+/gi;

function officialLoginUrl(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return null;
  }
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const officialHost = hostname === '163cn.tv'
    || hostname === 'music.163.com'
    || hostname.endsWith('.music.163.com');
  if (!officialHost) return null;
  if (/%(?:00|0a|0d)/i.test(url.href) || /[\u0000-\u001f\u007f]/.test(url.href)) return null;
  return url.href;
}

function urlClass(value) {
  try {
    const hostname = new URL(String(value)).hostname.toLowerCase();
    if (hostname === '163cn.tv') return 'CLOUD_VILLAGE_SHORT';
    if (hostname === 'music.163.com' || hostname.endsWith('.music.163.com')) return 'MUSIC_163';
    if (hostname === '163.com' || hostname.endsWith('.163.com')) return 'NETEASE_163';
    if (hostname === '126.net' || hostname.endsWith('.126.net')) return 'NETEASE_126';
    if (hostname === 'netease.com' || hostname.endsWith('.netease.com')) return 'NETEASE_CORP';
    return 'EXTERNAL';
  } catch {
    return 'INVALID';
  }
}

function urlSuffix(value) {
  try {
    const labels = new URL(String(value)).hostname.toLowerCase().split('.').filter(Boolean);
    const suffix = labels.slice(-2).join('.');
    return /^[a-z0-9.-]{1,128}$/.test(suffix) ? suffix : 'invalid';
  } catch {
    return 'invalid';
  }
}

function invalidAuthorizationUrl(allUrls) {
  const error = gatewayError('AUTHORIZATION_INVALID', 502, 'The official NetEase CLI did not return one authorization URL');
  error.urlCount = Math.min(allUrls.length, 512);
  error.urlClasses = Array.from(new Set(allUrls.map(urlClass))).sort();
  error.urlSuffixes = Array.from(new Set(allUrls.map(urlSuffix))).sort().slice(0, 16);
  return error;
}

function extractAuthorizationUrl(payload) {
  const found = new Set();
  const allUrls = [];
  const queue = [payload];
  let visited = 0;
  while (queue.length && visited < 512) {
    const value = queue.shift();
    visited += 1;
    if (typeof value === 'string') {
      for (const match of value.match(URL_PATTERN) || []) allUrls.push(match.replace(/[),.;]+$/, ''));
    } else if (Array.isArray(value)) {
      queue.push(...value.slice(0, 128));
    } else if (value && typeof value === 'object') {
      queue.push(...Object.values(value).slice(0, 128));
    }
  }
  for (const candidate of allUrls) {
    const normalized = officialLoginUrl(candidate);
    if (normalized) found.add(normalized);
  }
  if (found.size !== 1) throw invalidAuthorizationUrl(allUrls);
  return Array.from(found)[0];
}

function safeArtworkUrl(value) {
  try {
    const url = new URL(String(value || ''));
    const hostname = url.hostname.toLowerCase();
    const allowed = hostname === 'music.126.net' || hostname.endsWith('.music.126.net')
      || hostname === 'music.163.com' || hostname.endsWith('.music.163.com');
    return url.protocol === 'https:' && !url.username && !url.password && allowed ? url.href : '';
  } catch {
    return '';
  }
}

function accountCandidate(payload) {
  const queue = [payload];
  let visited = 0;
  while (queue.length && visited < 256) {
    const value = queue.shift();
    visited += 1;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const hasIdentity = value.userId != null || value.id != null || value.nickname != null || value.displayName != null;
    if (hasIdentity) return value;
    queue.push(...Object.values(value).filter((item) => item && typeof item === 'object').slice(0, 64));
  }
  return null;
}

function safeAccount(payload) {
  const source = accountCandidate(payload);
  if (!source) return null;
  const id = String(source.userId ?? source.id ?? '').slice(0, 128);
  const displayName = String(source.nickname ?? source.displayName ?? source.name ?? '').slice(0, 256);
  const avatarUrl = safeArtworkUrl(source.avatarUrl ?? source.avatar ?? source.avatarImgUrl);
  if (!id && !displayName && !avatarUrl) return null;
  return Object.freeze({ providerId: 'netease', id, displayName, avatarUrl, authenticated: true });
}

function pendingStatus(payload) {
  const message = String(payload?.message || payload?.error?.message || '');
  if (/过期|超时|expired|timed?\s*out/i.test(message)) return 'expired';
  if (/已扫码|扫码成功|scanned|confirm/i.test(message)) return 'scanned';
  if (/拒绝|失败|invalid|denied|failed|error/i.test(message)) return 'failed';
  return 'pending';
}

function safeFailure(error, fallbackCode = 'AUTHORIZATION_FAILED') {
  if (error instanceof GatewayError) return error;
  return gatewayError(fallbackCode, 502, 'The official NetEase authorization request failed');
}

function officialCommandContract(payload) {
  const lines = String(payload?.text || '')
    .split('\n')
    .slice(0, 512)
    .map((line) => line.slice(0, 512).replace(/[\t ]+$/g, ''))
    .filter((line) => line.trim());
  const commandNames = [];
  const seen = new Set();
  for (const line of lines) {
    if (/^\s/.test(line)) continue;
    const match = line.match(/^([a-z][a-z0-9-]*)\b/);
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    commandNames.push(match[1]);
  }
  return Object.freeze({ commandNames: Object.freeze(commandNames), lines: Object.freeze(lines) });
}

export function createNcmCliTransport(options = {}) {
  const { runner, state } = options;
  if (!runner?.run || !state?.create || !state?.resolve || !state?.remove) {
    throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI transport dependencies are invalid');
  }
  const appId = String(options.appId || '');
  const privateKey = String(options.privateKey || '');
  if (!appId || !privateKey) throw gatewayError('CLI_CONFIG_INVALID', 500, 'NetEase server credentials are required');
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const deviceIdForInstallation = typeof options.deviceIdForInstallation === 'function' ? options.deviceIdForInstallation : null;
  const qrEncoder = typeof options.qrEncoder === 'function'
    ? options.qrEncoder
    : (url) => QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 320 });

  async function startAuth({ installationToken, signal } = {}) {
    await state.pruneExpired?.(SESSION_DURATION_MS, clock());
    const runtime = await state.create();
    try {
      if (installationToken) {
        if (!deviceIdForInstallation || typeof runner.prepareDevice !== 'function') {
          throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase device identity boundary is unavailable');
        }
        const deviceId = String(deviceIdForInstallation(String(installationToken)) || '');
        await runner.prepareDevice(runtime.runtimeId, { deviceId, createdAt: clock() });
      }
      await runner.run(runtime.runtimeId, 'configureAppId', { appId, signal });
      await runner.run(runtime.runtimeId, 'configurePrivateKey', { privateKey, signal });
      const result = await runner.run(runtime.runtimeId, 'loginStart', { signal });
      if (result?.success !== true) throw gatewayError('AUTHORIZATION_FAILED', 502, 'The official NetEase authorization request failed');
      const loginUrl = extractAuthorizationUrl(result);
      const qrImageDataUrl = String(await qrEncoder(loginUrl));
      if (!/^data:image\/(?:png|svg\+xml);/i.test(qrImageDataUrl) || qrImageDataUrl.length > 512 * 1024) {
        throw gatewayError('AUTHORIZATION_INVALID', 502, 'The NetEase authorization QR code is invalid');
      }
      const expiresAt = clock() + AUTH_DURATION_MS;
      await state.checkpoint?.(runtime.runtimeId, { expiresAt });
      return Object.freeze({
        authorizationId: runtime.runtimeId,
        authorizationUrl: loginUrl,
        qrImageDataUrl,
        expiresAt,
      });
    } catch (error) {
      await state.remove(runtime.runtimeId);
      throw safeFailure(error);
    }
  }

  async function checkAuth({ authorizationId, signal } = {}) {
    const runtimeId = String(authorizationId || '');
    const prepared = typeof state.prepare === 'function'
      ? await state.prepare(runtimeId)
      : await state.exists(runtimeId);
    if (!prepared) throw gatewayError('AUTHORIZATION_NOT_FOUND', 404, 'The NetEase authorization request was not found');
    let result;
    try {
      result = await runner.run(runtimeId, 'loginCheck', { signal });
    } catch (error) {
      throw safeFailure(error);
    }
    let status = result?.success === true ? 'authorized' : pendingStatus(result);
    if (status === 'expired' || status === 'failed') {
      await state.remove(runtimeId);
      return Object.freeze({ status });
    }
    if (status !== 'authorized') {
      let resumed;
      try {
        resumed = await runner.run(runtimeId, 'loginResume', { signal });
      } catch (error) {
        if (error?.code !== 'CLI_TIMEOUT') {
          throw safeFailure(error);
        }
      }
      if (resumed?.success === true) {
        try {
          result = await runner.run(runtimeId, 'loginCheck', { signal });
        } catch (error) {
          throw safeFailure(error);
        }
        status = result?.success === true ? 'authorized' : pendingStatus(result);
      } else if (resumed) {
        status = pendingStatus(resumed);
      }
      if (status === 'expired' || status === 'failed') {
        await state.remove(runtimeId);
        return Object.freeze({ status });
      }
      if (status !== 'authorized') {
        await state.checkpoint?.(runtimeId, { expiresAt: clock() + AUTH_DURATION_MS });
        return Object.freeze({ status });
      }
    }
    const expiresAt = clock() + SESSION_DURATION_MS;
    await state.checkpoint?.(runtimeId, { expiresAt });
    return Object.freeze({
      status: 'authorized',
      account: safeAccount(result),
      authorization: Object.freeze({ runtimeId, expiresAt }),
    });
  }

  async function getSession({ authorization, signal } = {}) {
    const result = await checkAuth({ authorizationId: authorization?.runtimeId, signal });
    return Object.freeze({ authenticated: result.status === 'authorized', account: result.account ?? null });
  }

  async function inspectOfficialContract({ authorization, signal } = {}) {
    const runtimeId = String(authorization?.runtimeId || '');
    const prepared = typeof state.prepare === 'function'
      ? await state.prepare(runtimeId)
      : await state.exists(runtimeId);
    if (!prepared) throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to NetEase first');
    let result;
    let reconciliation;
    try {
      if (options.runtimeIdentity) {
        const appIdCheck = await runner.run(runtimeId, 'verifyConfigAppId', { signal });
        const keyCheck = await runner.run(runtimeId, 'verifyConfigPrivateKey', { signal });
        if (appIdCheck?.success !== true || keyCheck?.success !== true) throw gatewayError('CLI_CONFIG_INVALID', 503, 'The restored official CLI configuration is incomplete');
        const login = await runner.run(runtimeId, 'loginCheck', { signal });
        if (login?.success !== true) throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to NetEase first');
        const version = await runner.run(runtimeId, 'inspectVersion', { signal });
        result = await runner.run(runtimeId, 'inspectCommandsTrace', { signal });
        const identity = options.runtimeIdentity;
        reconciliation = Object.freeze({
          executable: Object.freeze({
            packageName: identity.packageName === '@music163/ncm-cli' ? identity.packageName : 'unknown',
            packageVersion: /^\d+\.\d+\.\d+$/.test(identity.packageVersion) ? identity.packageVersion : 'unknown',
            reportedVersion: /^\d+\.\d+\.\d+$/.test(version?.text) ? version.text : 'unknown',
            packageBinMatch: identity.packageBinMatch === true,
            invocation: 'absolute-package-bin',
            nodeVersion: /^v\d+\.\d+\.\d+$/.test(identity.nodeVersion) ? identity.nodeVersion : 'unknown',
            pathLookupFound: identity.pathLookupFound === true,
            pathLookupMatchesPackageBin: identity.pathLookupMatchesPackageBin === true,
          }),
          configuration: Object.freeze({ appIdConfigured: true, privateKeyConfigured: true }),
          authenticated: true,
          dynamicDiscovery: Object.freeze({ networkTrace: contractTrace.normalizeTrace(result?.networkTrace) }),
        });
      } else {
        result = await runner.run(runtimeId, 'inspectCommands', { signal });
      }
      await runner.run(runtimeId, 'inspectRootHelp', { signal });
    } catch (error) {
      throw safeFailure(error, 'CLI_CONTRACT_UNAVAILABLE');
    }
    const helpTextByCommand = {};
    try {
      for (const commandName of inspectableOfficialContentCommands(result?.text)) {
        const help = await runner.run(runtimeId, 'inspectCommandHelp', { commandName, signal });
        helpTextByCommand[commandName] = help?.text || '';
      }
    } catch (error) {
      throw safeFailure(error, 'CLI_CONTRACT_UNAVAILABLE');
    }
    const contract = parseOfficialContentContract({
      commandsText: result?.text,
      helpTextByCommand,
    });
    await state.checkpoint?.(runtimeId, { expiresAt: clock() + SESSION_DURATION_MS });
    return reconciliation ? Object.freeze({ ...contract, reconciliation }) : contract;
  }

  async function logout({ authorization, signal } = {}) {
    const runtimeId = String(authorization?.runtimeId || '');
    const prepared = typeof state.prepare === 'function'
      ? await state.prepare(runtimeId)
      : await state.exists(runtimeId);
    if (!prepared) return Object.freeze({ authenticated: false });
    try {
      await runner.run(runtimeId, 'logout', { signal });
    } catch {
      // Destroying the isolated CLI home still signs Daily Music out locally.
    } finally {
      await state.remove(runtimeId);
    }
    return Object.freeze({ authenticated: false });
  }

  return Object.freeze({ checkAuth, getSession, inspectOfficialContract, logout, startAuth });
}
