import { createCorsPolicy } from './cors.js';
import { assertCsrf, createCsrfToken } from './csrf.js';
import { GatewayError, gatewayError } from './errors.js';
import { createAuthorizationRequest, validateAuthorizationCallback } from './oauth.js';
import { createRateLimiter } from './rate-limit.js';
import { redact } from './redaction.js';
import { failure, jsonResponse, success } from './response.js';
import { serializeSessionCookie, serializeSessionCookieClear } from './sessions.js';
import { parsePagination, parsePlaylistId, parseSearch, readJsonBody } from './validation.js';

const API_PREFIX = '/api/spotify';
const ANONYMOUS_DURATION_MS = 24 * 60 * 60_000;
const AUTHENTICATED_DURATION_MS = 30 * 24 * 60 * 60_000;

function cookieName(production) {
  return production ? '__Host-daily_music_spotify' : 'daily_music_spotify';
}

function readCookie(request, name) {
  for (const item of String(request.headers.get('cookie') || '').split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(item.slice(separator + 1).trim()); }
    catch { throw gatewayError('SESSION_INVALID', 401, 'The session is invalid'); }
  }
  return '';
}

function knownPath(pathname) {
  return pathname === `${API_PREFIX}/capabilities`
    || pathname === `${API_PREFIX}/session`
    || pathname === `${API_PREFIX}/auth/start`
    || pathname === `${API_PREFIX}/auth/complete`
    || pathname === `${API_PREFIX}/logout`
    || pathname === `${API_PREFIX}/profile`
    || pathname === `${API_PREFIX}/search`
    || pathname === `${API_PREFIX}/playlists`
    || pathname === `${API_PREFIX}/saved-tracks`
    || /^\/api\/spotify\/playlists\/[^/]+$/.test(pathname);
}

function exactBodyKeys(body, expected) {
  const keys = Object.keys(body).sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== [...expected].sort()[index])) {
    throw gatewayError('INVALID_REQUEST', 400, 'The request body contains unexpected fields');
  }
}

export function createGateway(options = {}) {
  const { config, client, sessions } = options;
  if (!config || !client || !sessions) throw gatewayError('CONFIG_INVALID', 500, 'Gateway configuration, client, and sessions are required');
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const cryptoImpl = options.crypto || globalThis.crypto;
  const logger = options.logger || console;
  const production = config.mode === 'production';
  const name = cookieName(production);
  const cors = createCorsPolicy(config.allowedOrigins);
  const limiter = createRateLimiter({ limit: 120, windowMs: 60_000, clock });

  function requireCapability(capability) {
    if (!config.capabilities[capability]) throw gatewayError('CAPABILITY_UNAVAILABLE', 501, `Spotify ${capability} is not available`);
  }

  async function persist(id, data, expiresAt = clock() + ANONYMOUS_DURATION_MS) {
    await sessions.write(id, data, expiresAt);
  }

  async function openSession(request, options = {}) {
    const id = readCookie(request, name);
    const data = id ? await sessions.read(id) : null;
    if (data) return { id, data };
    if (!options.create) {
      if (options.required) throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to Spotify first');
      return null;
    }
    if (!config.providerConfigured) return null;
    const created = { csrf: createCsrfToken(cryptoImpl), authenticated: false, account: null };
    const createdId = await sessions.create(created, clock() + ANONYMOUS_DURATION_MS);
    return { id: createdId, data: created, created: true };
  }

  async function authenticatedSession(request) {
    const session = await openSession(request, { required: true });
    if (!session?.data?.authenticated || !session.data.authorization) throw gatewayError('AUTHENTICATION_REQUIRED', 401, 'Sign in to Spotify first');
    return session;
  }

  function setCookie(headers, id, durationMs = ANONYMOUS_DURATION_MS) {
    headers.append('set-cookie', serializeSessionCookie(id, { production, maxAgeSeconds: Math.floor(durationMs / 1000) }));
  }

  async function safeClientResult(session, promise) {
    const result = await promise;
    if (!result || typeof result !== 'object' || !Object.hasOwn(result, 'data')) throw gatewayError('SPOTIFY_RESPONSE_INVALID', 502, 'Spotify returned an invalid response');
    if (result.authorization) {
      session.data.authorization = result.authorization;
      await persist(session.id, session.data, clock() + AUTHENTICATED_DURATION_MS);
    }
    return result.data;
  }

  async function route(request, url, headers) {
    const pathname = url.pathname;
    const method = request.method.toUpperCase();
    if (!knownPath(pathname)) throw gatewayError('NOT_FOUND', 404, 'The gateway route was not found');
    const writePaths = new Set([`${API_PREFIX}/auth/start`, `${API_PREFIX}/auth/complete`, `${API_PREFIX}/logout`]);
    const expectedMethod = writePaths.has(pathname) ? 'POST' : 'GET';
    if (method !== expectedMethod) throw gatewayError('METHOD_NOT_ALLOWED', 405, 'The request method is not allowed');

    if (pathname === `${API_PREFIX}/capabilities`) return success(config.capabilities, 200, headers);

    if (pathname === `${API_PREFIX}/session`) {
      const session = await openSession(request, { create: true });
      if (!session) return success({ authenticated: false, configured: false, account: null, csrfToken: null }, 200, headers);
      if (session.created) setCookie(headers, session.id);
      return success({
        authenticated: session.data.authenticated === true,
        configured: true,
        account: session.data.authenticated ? session.data.account : null,
        csrfToken: session.data.csrf,
      }, 200, headers);
    }

    if (pathname === `${API_PREFIX}/auth/start`) {
      requireCapability('authentication');
      const session = await openSession(request, { required: true });
      assertCsrf(request, session.data);
      const body = await readJsonBody(request);
      exactBodyKeys(body, []);
      const server = config.readServerConfig();
      const pending = await createAuthorizationRequest({ clientId: server.clientId, redirectUri: config.redirectUri, crypto: cryptoImpl, clock });
      session.data.pendingOAuth = {
        state: pending.state, codeVerifier: pending.codeVerifier, expiresAt: pending.expiresAt,
        scopes: [...pending.scopes], consumed: false,
      };
      await persist(session.id, session.data, clock() + ANONYMOUS_DURATION_MS);
      return success({ authorizationUrl: pending.authorizationUrl, expiresAt: pending.expiresAt }, 200, headers);
    }

    if (pathname === `${API_PREFIX}/auth/complete`) {
      requireCapability('authentication');
      const session = await openSession(request, { required: true });
      assertCsrf(request, session.data);
      const body = await readJsonBody(request);
      exactBodyKeys(body, ['callbackUrl']);
      const pending = session.data.pendingOAuth;
      const validated = validateAuthorizationCallback(body.callbackUrl, pending, { redirectUri: config.redirectUri, clock });
      delete session.data.pendingOAuth;
      await persist(session.id, session.data, clock() + ANONYMOUS_DURATION_MS);
      const authorization = await client.exchangeCode({ code: validated.code, codeVerifier: pending.codeVerifier, scopes: pending.scopes });
      const profile = await client.getProfile({ authorization });
      session.data.authenticated = true;
      session.data.account = profile.data;
      session.data.authorization = profile.authorization || authorization;
      await persist(session.id, session.data, clock() + AUTHENTICATED_DURATION_MS);
      setCookie(headers, session.id, AUTHENTICATED_DURATION_MS);
      return success({ authenticated: true, account: session.data.account }, 200, headers);
    }

    if (pathname === `${API_PREFIX}/logout`) {
      requireCapability('authentication');
      const session = await openSession(request, { required: true });
      assertCsrf(request, session.data);
      await sessions.delete(session.id);
      headers.append('set-cookie', serializeSessionCookieClear({ production }));
      return success({ authenticated: false, account: null }, 200, headers);
    }

    const session = await authenticatedSession(request);
    if (pathname === `${API_PREFIX}/profile`) {
      requireCapability('profile');
      return success(await safeClientResult(session, client.getProfile({ authorization: session.data.authorization })), 200, headers);
    }
    if (pathname === `${API_PREFIX}/search`) {
      requireCapability('search');
      const input = parseSearch(url);
      return success(await safeClientResult(session, client.search({ ...input, authorization: session.data.authorization })), 200, headers);
    }
    if (pathname === `${API_PREFIX}/playlists`) {
      requireCapability('playlists');
      const input = parsePagination(url, { defaultLimit: 20, maximumLimit: 50 });
      return success(await safeClientResult(session, client.getPlaylists({ ...input, authorization: session.data.authorization })), 200, headers);
    }
    if (pathname === `${API_PREFIX}/saved-tracks`) {
      requireCapability('savedTracks');
      const input = parsePagination(url, { defaultLimit: 20, maximumLimit: 50 });
      return success(await safeClientResult(session, client.getSavedTracks({ ...input, authorization: session.data.authorization })), 200, headers);
    }
    const playlistMatch = pathname.match(/^\/api\/spotify\/playlists\/([^/]+)$/);
    if (playlistMatch) {
      requireCapability('playlistDetails');
      const playlistId = parsePlaylistId(decodeURIComponent(playlistMatch[1]));
      const input = parsePagination(url, { defaultLimit: 20, maximumLimit: 50 });
      return success(await safeClientResult(session, client.getPlaylist({ playlistId, ...input, authorization: session.data.authorization })), 200, headers);
    }
    throw gatewayError('NOT_FOUND', 404, 'The gateway route was not found');
  }

  return Object.freeze({
    async handle(request) {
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
        limiter.consume(`${origin}|${url.pathname}`);
        if (request.method === 'OPTIONS') {
          if (!knownPath(url.pathname)) throw gatewayError('NOT_FOUND', 404, 'The gateway route was not found');
          return new Response(null, { status: 204, headers });
        }
        return await route(request, url, headers);
      } catch (error) {
        const publicError = error instanceof GatewayError ? error : gatewayError('INTERNAL_ERROR', 500, 'The Spotify gateway could not complete the request');
        const log = publicError.status >= 500 ? logger.error : logger.warn;
        if (typeof log === 'function') log.call(logger, 'Spotify gateway request failed', redact({ method: request.method, pathname: url.pathname, error }));
        return failure(publicError, headers);
      }
    },
  });
}
