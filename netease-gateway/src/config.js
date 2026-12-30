import { normalizeCapabilities } from './capabilities.js';
import { gatewayError } from './errors.js';
import path from 'node:path';

const CHROME_EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const LOOPBACK_ORIGIN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;

function invalid(message) {
  throw gatewayError('CONFIG_INVALID', 500, message);
}

function cleanSecret(value, maxLength) {
  const result = String(value ?? '').trim();
  if (result.length > maxLength) invalid('A server secret exceeds its maximum length');
  return result;
}

function parseOrigins(value, mode) {
  const origins = Array.from(new Set(String(value || '').split(',').map((item) => item.trim()).filter(Boolean)));
  if (!origins.length) invalid('ALLOWED_EXTENSION_ORIGINS is required when NetEase credentials are configured');
  for (const origin of origins) {
    if (origin === '*' || origin.includes('*')) invalid('Wildcard origins are forbidden');
    if (CHROME_EXTENSION_ORIGIN.test(origin)) continue;
    if (mode === 'development' && LOOPBACK_ORIGIN.test(origin)) {
      const port = Number(new URL(origin).port);
      if (port >= 1 && port <= 65535) continue;
    }
    invalid(`Origin is not allowed in ${mode} mode`);
  }
  return Object.freeze(origins);
}

export function loadConfig(env = {}, options = {}) {
  const mode = options.mode || env.NODE_ENV || 'production';
  if (mode !== 'production' && mode !== 'development') invalid('Mode must be production or development');

  const appId = cleanSecret(env.NETEASE_APP_ID, 256);
  const privateKey = cleanSecret(env.NETEASE_PRIVATE_KEY, 32768);
  const sessionSecret = cleanSecret(env.SESSION_SECRET, 4096);
  const cliRuntime = cleanSecret(env.NETEASE_CLI_RUNTIME, 32);
  const cliStateDir = cleanSecret(env.NETEASE_CLI_STATE_DIR, 4096);
  const hasAnyCredential = !!(appId || privateKey || sessionSecret || String(env.ALLOWED_EXTENSION_ORIGINS || '').trim());
  const hasCredentials = !!(appId && privateKey && sessionSecret && String(env.ALLOWED_EXTENSION_ORIGINS || '').trim());

  if (hasAnyCredential && !hasCredentials) invalid('All NetEase gateway credentials and allowed origins must be supplied together');
  if (hasCredentials && sessionSecret.length < 32) invalid('SESSION_SECRET must contain at least 32 characters');

  if (cliRuntime && cliRuntime !== 'persistent' && cliRuntime !== 'vercel-blob') {
    invalid('NETEASE_CLI_RUNTIME must be persistent or vercel-blob when configured');
  }
  if (!cliRuntime && cliStateDir) invalid('NETEASE_CLI_STATE_DIR requires persistent CLI mode');
  if (cliRuntime === 'vercel-blob' && cliStateDir) invalid('NETEASE_CLI_STATE_DIR is not used in Vercel Blob mode');
  if (hasCredentials && cliRuntime === 'persistent') {
    if (!path.isAbsolute(cliStateDir)) invalid('NETEASE_CLI_STATE_DIR must be an absolute path');
    const resolvedStateDir = path.resolve(cliStateDir);
    if (resolvedStateDir === path.parse(resolvedStateDir).root) invalid('NETEASE_CLI_STATE_DIR cannot be a filesystem root');
  }

  const allowedOrigins = hasCredentials ? parseOrigins(env.ALLOWED_EXTENSION_ORIGINS, mode) : Object.freeze([]);
  const serverlessRuntime = !!String(env.VERCEL || env.VERCEL_ENV || '').trim();
  const runtimeMatchesHost = (cliRuntime === 'persistent' && !serverlessRuntime)
    || (cliRuntime === 'vercel-blob' && serverlessRuntime);
  const cliEnabled = hasCredentials
    && runtimeMatchesHost
    && options.runtimeAvailable !== false;
  const capabilities = normalizeCapabilities(options.officialCapabilities, cliEnabled);
  const config = {
    mode,
    providerEnabled: hasCredentials,
    cliEnabled,
    serverlessRuntime,
    authEnabled: hasCredentials && capabilities.authentication,
    playbackEnabled: hasCredentials && capabilities.playback,
    allowedOrigins,
    capabilities,
  };
  Object.defineProperty(config, 'readServerSecrets', {
    enumerable: false,
    configurable: false,
    writable: false,
    value: () => Object.freeze({ appId, privateKey, sessionSecret }),
  });
  Object.defineProperty(config, 'readRuntimeConfig', {
    enumerable: false,
    configurable: false,
    writable: false,
    value: () => Object.freeze({
      runtime: cliRuntime || 'disabled',
      stateDir: cliStateDir ? path.resolve(cliStateDir) : '',
    }),
  });
  return Object.freeze(config);
}
