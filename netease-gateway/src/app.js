import { createCorsPolicy } from './cors.js';
import { assertCsrf, createCsrfToken } from './csrf.js';
import { GatewayError, gatewayError } from './errors.js';
import { createRateLimiter } from './rate-limit.js';
import { redact } from './redaction.js';
import { createRequestController } from './request-control.js';
import { failure, jsonResponse, success } from './response.js';
import { createSessionCodec, serializeSessionCookie, serializeSessionCookieClear } from './sessions.js';
import { parsePagination, parsePlaylistId, parseSearch, parseTrackId, readJsonBody } from './validation.js';

const API_PREFIX = '/api/netease';
const SESSION_DURATION_MS = 24 * 60 * 60_000;
const AUTH_DURATION_MS = 10 * 60_000;

function cookieName(production) {
  return production ? '__Host-mineradio_netease' : 'mineradio_netease';
}

function readCookie(request, name) {
  const cookies = String(request.headers.get('cookie') || '').split(';');
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim());
    } catch {
      throw gatewayError('SESSION_INVALID', 401, 'The session is invalid');
    }
  }
  return '';
}

function clientOptions(session, extra = {}) {
  return { authorization: session.authorization, ...extra };
}

function knownPath(pathname) {
  return pathname === `${API_PREFIX}/capabilities`
    || pathname === `${API_PREFIX}/session`
    || pathname === `${API_PREFIX}/auth/start`
    || pathname === `${API_PREFIX}/auth/status`
    || pathname === `${API_PREFIX}/contract`
    || pathname === `${API_PREFIX}/logout`
    || pathname === `${API_PREFIX}/profile`
    || pathname === `${API_PREFIX}/playlists`
    || pathname === `${API_PREFIX}/liked`
    || pathname === `${API_PREFIX}/search`
    || /^\/api\/netease\/playlists\/[^/]+$/.test(pathname)
    || /^\/api\/netease\/tracks\/[^/]+(?:\/(?:lyrics|playback))?$/.test(pathname);
}

export function createGateway(options = {}) {
  const { config, client } = options;
  if (!config || !client) throw gatewayError('CONFIG_INVALID', 500, 'Gateway configuration and client are required');
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const cryptoImpl = options.crypto || globalThis.crypto;
  const logger = options.logger || console;
  const production = config.mode === 'production';
  const secrets = config.readServerSecrets();
  const sessions = config.providerEnabled
    ? createSessionCodec(secrets.sessionSecret, cryptoImpl, clock)
    : Object.freeze({
      async seal() { throw gatewayError('CAPABILITY_UNAVAILABLE', 501, 'NetEase is not configured'); },
      async open() { throw gatewayError('CAPABILITY_UNAVAILABLE', 501, 'NetEase is not configured'); },
    });
  const cors = createCorsPolicy(config.allowedOrigins);
  const limiter = createRateLimiter({ limit: 120, windowMs: 60_000, clock });
  const requests = createRequestController();
  const sessionCookieName = cookieName(production);

  async function openSession(request, required = true) {
    const token = readCookie(request, sessionCookieName);
    if (!token) {
      if (!required) return null;
      throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to NetEase first');
    }
    const session = await sessions.open(token);
    if (required && (session.status !== 'authorized' || !session.authorization)) {
      throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to NetEase first');
    }
    return session;
  }

  async function sealedCookie(session, expiresAt) {
    const expiry = Math.max(clock() + 1_000, Number(expiresAt) || clock() + SESSION_DURATION_MS);
    const token = await sessions.seal(session, expiry);
    return serializeSessionCookie(token, {
      production,
      maxAgeSeconds: Math.max(1, Math.floor((expiry - clock()) / 1000)),
    });
  }

  function requireCapability(name) {
    if (!config.capabilities[name]) throw gatewayError('CAPABILITY_UNAVAILABLE', 501, `NetEase ${name} is not available`);
  }

  function controlled(key, operation, idempotent = true) {
    return requests.run(key, operation, { idempotent, maxRetries: idempotent ? 2 : 0, timeoutMs: 10_000 });
  }

  async function route(request, url, headers) {
    const { pathname } = url;
    const method = request.method.toUpperCase();
    if (!knownPath(pathname)) throw gatewayError('NOT_FOUND', 404, 'The gateway route was not found');
    const expectedMethod = pathname === `${API_PREFIX}/auth/start` || pathname === `${API_PREFIX}/logout` ? 'POST' : 'GET';
    if (method !== expectedMethod) throw gatewayError('METHOD_NOT_ALLOWED', 405, 'The request method is not allowed');
    const initialPlaylistMatch = pathname.match(/^\/api\/netease\/playlists\/([^/]+)$/);
    const initialTrackMatch = pathname.match(/^\/api\/netease\/tracks\/([^/]+)(?:\/(lyrics|playback))?$/);
    const validatedPlaylistId = initialPlaylistMatch
      ? parsePlaylistId(decodeURIComponent(initialPlaylistMatch[1])) : null;
    const validatedTrackId = initialTrackMatch
      ? parseTrackId(decodeURIComponent(initialTrackMatch[1])) : null;

    if (pathname === `${API_PREFIX}/capabilities` && method === 'GET') {
      return success(config.capabilities, 200, headers);
    }

    if (pathname === `${API_PREFIX}/auth/start` && method === 'POST') {
      requireCapability('authentication');
      const body = await readJsonBody(request);
      const locale = body.locale === 'zh-CN' ? 'zh-CN' : body.locale === 'en-US' ? 'en-US' : null;
      if (!locale) throw gatewayError('INVALID_LOCALE', 400, 'Locale must be en-US or zh-CN');
      const installationToken = String(body.installationToken || '');
      if (installationToken && !/^[A-Za-z0-9_-]{43}$/.test(installationToken)) {
        throw gatewayError('INVALID_INSTALLATION_ID', 400, 'The installation identity is invalid');
      }
      const csrf = createCsrfToken(cryptoImpl);
      const result = await controlled('auth:start', ({ signal }) => client.startAuth({ locale, installationToken, signal }), false);
      const expiresAt = Math.min(Number(result.expiresAt) || clock() + AUTH_DURATION_MS, clock() + AUTH_DURATION_MS);
      headers.append('set-cookie', await sealedCookie({
        csrf,
        authorizationId: result.authorizationId,
        status: 'pending',
      }, expiresAt));
      return success({
        status: 'pending',
        authorizationUrl: result.authorizationUrl,
        qrImageDataUrl: result.qrImageDataUrl,
        expiresAt,
        csrfToken: csrf,
      }, 200, headers);
    }

    if (pathname === `${API_PREFIX}/auth/status` && method === 'GET') {
      requireCapability('authentication');
      const session = await openSession(request, false);
      if (!session?.authorizationId) throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Start NetEase authorization first');
      const result = await controlled(`auth:status:${session.authorizationId}`, ({ signal }) => client.checkAuth({
        authorizationId: session.authorizationId,
        signal,
      }));
      if (result.status !== 'authorized') {
        const expiresAt = clock() + AUTH_DURATION_MS;
        headers.append('set-cookie', await sealedCookie(session, expiresAt));
        return success({ status: result.status, account: null }, 200, headers);
      }
      const nextSession = {
        csrf: session.csrf,
        status: 'authorized',
        account: result.account,
        authorization: result.authorization,
      };
      const expiresAt = Math.min(Number(result.authorization?.expiresAt) || clock() + SESSION_DURATION_MS, clock() + SESSION_DURATION_MS);
      headers.append('set-cookie', await sealedCookie(nextSession, expiresAt));
      return success({ status: 'authorized', account: result.account }, 200, headers);
    }

    if (pathname === `${API_PREFIX}/session` && method === 'GET') {
      const session = await openSession(request, false);
      if (!session || session.status !== 'authorized') {
        return success({ authenticated: false, account: null, csrfToken: null }, 200, headers);
      }
      return success({ authenticated: true, account: session.account, csrfToken: session.csrf }, 200, headers);
    }

    if (pathname === `${API_PREFIX}/logout` && method === 'POST') {
      requireCapability('authentication');
      const session = await openSession(request);
      assertCsrf(request, session);
      await controlled('auth:logout', ({ signal }) => client.logout(clientOptions(session, { signal })), false);
      headers.append('set-cookie', serializeSessionCookieClear({ production }));
      return success({ authenticated: false, account: null }, 200, headers);
    }

    const session = await openSession(request);
    if (pathname === `${API_PREFIX}/contract` && method === 'GET') {
      requireCapability('authentication');
      return success(await controlled('contract', ({ signal }) => client.inspectOfficialContract(clientOptions(session, { signal }))), 200, headers);
    }
    if (pathname === `${API_PREFIX}/profile` && method === 'GET') {
      requireCapability('profile');
      return success(await controlled('profile', ({ signal }) => client.getProfile(clientOptions(session, { signal }))), 200, headers);
    }
    if (pathname === `${API_PREFIX}/playlists` && method === 'GET') {
      requireCapability('playlists');
      const pagination = parsePagination(url);
      return success(await controlled(`playlists:${pagination.limit}:${pagination.offset}`, ({ signal }) => client.getPlaylists(clientOptions(session, { ...pagination, signal }))), 200, headers);
    }
    if (pathname === `${API_PREFIX}/liked` && method === 'GET') {
      requireCapability('likedSongs');
      const pagination = parsePagination(url);
      return success(await controlled(`liked:${pagination.limit}:${pagination.offset}`, ({ signal }) => client.getLikedSongs(clientOptions(session, { ...pagination, signal }))), 200, headers);
    }
    if (pathname === `${API_PREFIX}/search` && method === 'GET') {
      requireCapability('search');
      const search = parseSearch(url);
      return success(await controlled(`search:${JSON.stringify(search)}`, ({ signal }) => client.search(clientOptions(session, { ...search, signal }))), 200, headers);
    }

    const playlistMatch = initialPlaylistMatch;
    if (playlistMatch && method === 'GET') {
      requireCapability('playlistDetails');
      const playlistId = validatedPlaylistId;
      return success(await controlled(`playlist:${playlistId}`, ({ signal }) => client.getPlaylist(clientOptions(session, { playlistId, signal }))), 200, headers);
    }

    const trackMatch = initialTrackMatch;
    if (trackMatch && method === 'GET') {
      const trackId = validatedTrackId;
      const operation = trackMatch[2] || 'track';
      if (operation === 'lyrics') {
        requireCapability('lyrics');
        return success(await controlled(`lyrics:${trackId}`, ({ signal }) => client.getLyrics(clientOptions(session, { trackId, signal }))), 200, headers);
      }
      if (operation === 'playback') {
        requireCapability('playback');
        return success(await controlled(`playback:${trackId}`, ({ signal }) => client.getPlayback(clientOptions(session, { trackId, signal }))), 200, headers);
      }
      requireCapability('trackMetadata');
      return success(await controlled(`track:${trackId}`, ({ signal }) => client.getTrack(clientOptions(session, { trackId, signal }))), 200, headers);
    }

    if (knownPath(pathname)) throw gatewayError('METHOD_NOT_ALLOWED', 405, 'The request method is not allowed');
    throw gatewayError('NOT_FOUND', 404, 'The gateway route was not found');
  }

  async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === '/health' || url.pathname === '/api/health') {
      if (request.method !== 'GET') return failure(gatewayError('METHOD_NOT_ALLOWED', 405, 'The request method is not allowed'));
      return jsonResponse({ status: 'ok' });
    }
    if (!url.pathname.startsWith(API_PREFIX)) return failure(gatewayError('NOT_FOUND', 404, 'The gateway route was not found'));

    let headers;
    try {
      const origin = cors.assertOrigin(request);
      headers = cors.headers(origin);
      limiter.consume(origin);
      if (request.method === 'OPTIONS') {
        if (!knownPath(url.pathname)) throw gatewayError('NOT_FOUND', 404, 'The gateway route was not found');
        return new Response(null, { status: 204, headers });
      }
      return await route(request, url, headers);
    } catch (error) {
      const publicError = error instanceof GatewayError
        ? error : gatewayError('INTERNAL_ERROR', 500, 'The gateway could not complete the request');
      const log = publicError.status >= 500 ? logger.error : logger.warn;
      if (typeof log === 'function') {
        log.call(logger, 'NetEase gateway request failed', redact({ method: request.method, pathname: url.pathname, error }));
      }
      return failure(publicError, headers);
    }
  }

  return Object.freeze({ handle });
}
