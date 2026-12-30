import { gatewayError } from './errors.js';

const EXTENSION_ORIGIN = /^chrome-extension:\/\/([a-p]{32})$/;
const LOOPBACK_ORIGIN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
const CLIENT_ID = /^[A-Za-z0-9_-]{16,128}$/;

const EMPTY_CAPABILITIES = Object.freeze({
  authentication: false,
  profile: false,
  search: false,
  playlists: false,
  playlistDetails: false,
  savedTracks: false,
  playback: false,
  lyrics: false,
});

function invalid(message) {
  throw gatewayError('CONFIG_INVALID', 500, message);
}

function exactOrigin(value, options = {}) {
  let url;
  try { url = new URL(String(value || '')); } catch { invalid(`${options.name} must be an exact origin`); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') invalid(`${options.name} must be an exact origin`);
  if (options.httpsOnly && url.protocol !== 'https:') invalid(`${options.name} must use HTTPS`);
  if (!options.httpsOnly && !['http:', 'https:'].includes(url.protocol)) invalid(`${options.name} is invalid`);
  return url.origin;
}

function extensionOrigin(value, mode) {
  const origin = String(value || '').trim();
  const extensionMatch = origin.match(EXTENSION_ORIGIN);
  if (extensionMatch) return { origin, extensionId: extensionMatch[1] };
  if (mode === 'development' && LOOPBACK_ORIGIN.test(origin)) {
    const port = Number(new URL(origin).port);
    if (port >= 1 && port <= 65535) return { origin, extensionId: '' };
  }
  invalid(`ALLOWED_EXTENSION_ORIGINS is not allowed in ${mode} mode`);
}

function redirectUri(value, extensionId) {
  let url;
  try { url = new URL(String(value || '')); } catch { invalid('SPOTIFY_REDIRECT_URI is invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/spotify') {
    invalid('SPOTIFY_REDIRECT_URI must be the exact Chrome Identity callback');
  }
  if (!extensionId || url.hostname !== `${extensionId}.chromiumapp.org`) invalid('SPOTIFY_REDIRECT_URI does not match the extension ID');
  return url.toString();
}

export function loadConfig(env = {}, options = {}) {
  const mode = options.mode || env.NODE_ENV || 'production';
  if (!['production', 'development'].includes(mode)) invalid('Mode must be production or development');
  if (String(env.SPOTIFY_CLIENT_SECRET || '').trim()) invalid('A Spotify client secret must never be configured');
  if (String(env.SPOTIFY_SCOPES || '').trim()) invalid('Spotify scopes are fixed in source and cannot be overridden');

  const clientId = String(env.SPOTIFY_CLIENT_ID || '').trim();
  const gatewayValue = String(env.SPOTIFY_GATEWAY_ORIGIN || '').trim();
  const redirectValue = String(env.SPOTIFY_REDIRECT_URI || '').trim();
  const allowedValue = String(env.ALLOWED_EXTENSION_ORIGINS || '').trim();
  const sessionSecret = String(env.SESSION_SECRET || '').trim();
  const sessionRuntime = String(env.SPOTIFY_SESSION_RUNTIME || '').trim();
  const supplied = [clientId, gatewayValue, redirectValue, allowedValue, sessionSecret, sessionRuntime];
  const hasAny = supplied.some(Boolean);
  const hasAll = supplied.every(Boolean);
  if (hasAny && !hasAll) invalid('All Spotify gateway configuration values must be supplied together');
  if (!hasAny) {
    const config = { mode, providerConfigured: false, allowedOrigins: Object.freeze([]), gatewayOrigin: '', redirectUri: '', capabilities: EMPTY_CAPABILITIES };
    Object.defineProperty(config, 'readServerConfig', { enumerable: false, value: () => Object.freeze({ clientId: '', sessionSecret: '', sessionRuntime: 'disabled' }) });
    return Object.freeze(config);
  }

  if (!CLIENT_ID.test(clientId)) invalid('SPOTIFY_CLIENT_ID is invalid');
  if (sessionSecret.length < 32 || sessionSecret.length > 4096) invalid('SESSION_SECRET must contain 32 to 4096 characters');
  const extension = extensionOrigin(allowedValue, mode);
  if (!extension.extensionId) invalid('Spotify OAuth requires an exact Chrome extension origin');
  const gatewayOrigin = exactOrigin(gatewayValue, { name: 'SPOTIFY_GATEWAY_ORIGIN', httpsOnly: mode === 'production' });
  const approvedRedirect = redirectUri(redirectValue, extension.extensionId);
  const serverless = !!String(env.VERCEL || env.VERCEL_ENV || '').trim();
  const storageAvailable = options.storageAvailable ?? !!String(env.BLOB_READ_WRITE_TOKEN || '').trim();
  if (mode === 'production' && sessionRuntime !== 'vercel-blob') invalid('Production Spotify sessions require the private Vercel Blob runtime');
  if (mode === 'production' && (!serverless || !storageAvailable)) invalid('Production Spotify sessions require an available private Vercel Blob store');
  if (mode === 'development' && !['memory', 'vercel-blob'].includes(sessionRuntime)) invalid('Development Spotify sessions require memory or vercel-blob');

  const verified = String(env.SPOTIFY_VERIFIED_READ_ONLY || '') === '1';
  const capabilities = verified ? Object.freeze({
    ...EMPTY_CAPABILITIES,
    authentication: true,
    profile: true,
    search: true,
    playlists: true,
    playlistDetails: true,
    savedTracks: true,
  }) : EMPTY_CAPABILITIES;
  const config = {
    mode,
    providerConfigured: true,
    allowedOrigins: Object.freeze([extension.origin]),
    gatewayOrigin,
    redirectUri: approvedRedirect,
    capabilities,
  };
  Object.defineProperty(config, 'readServerConfig', {
    enumerable: false,
    value: () => Object.freeze({ clientId, sessionSecret, sessionRuntime }),
  });
  return Object.freeze(config);
}
