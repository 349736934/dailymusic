import { gatewayError } from './errors.js';

const OPAQUE_ID = /^[A-Za-z0-9._~-]{1,128}$/;
const SEARCH_TYPES = new Set(['song', 'playlist', 'album', 'artist']);

function parseOpaqueId(value, code) {
  const id = String(value ?? '').trim();
  if (!OPAQUE_ID.test(id)) throw gatewayError(code, 400, 'The provider identifier is invalid');
  return id;
}

export function parseTrackId(value) {
  return parseOpaqueId(value, 'INVALID_TRACK_ID');
}

export function parsePlaylistId(value) {
  return parseOpaqueId(value, 'INVALID_PLAYLIST_ID');
}

function integerParameter(url, name, fallback, minimum, maximum) {
  const raw = url.searchParams.get(name);
  if (raw == null || raw === '') return fallback;
  if (!/^(0|[1-9]\d*)$/.test(raw)) throw gatewayError('INVALID_PAGINATION', 400, `${name} must be an integer`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw gatewayError('INVALID_PAGINATION', 400, `${name} is outside the supported range`);
  }
  return value;
}

export function parsePagination(url, options = {}) {
  const maximumLimit = Number.isSafeInteger(options.maximumLimit) ? options.maximumLimit : 100;
  const defaultLimit = Number.isSafeInteger(options.defaultLimit) ? options.defaultLimit : 50;
  const maximumOffset = Number.isSafeInteger(options.maximumOffset) ? options.maximumOffset : 10000;
  return {
    limit: integerParameter(url, 'limit', defaultLimit, 1, maximumLimit),
    offset: integerParameter(url, 'offset', 0, 0, maximumOffset),
  };
}

export function parseSearch(url) {
  const query = String(url.searchParams.get('q') ?? '').trim();
  if (!query || query.length > 200) throw gatewayError('INVALID_SEARCH', 400, 'Search text must contain 1 to 200 characters');
  const type = String(url.searchParams.get('type') || 'song');
  if (!SEARCH_TYPES.has(type)) throw gatewayError('INVALID_SEARCH_TYPE', 400, 'Search type is not supported');
  const pagination = parsePagination(url, { maximumLimit: 50, defaultLimit: 20, maximumOffset: 10000 });
  return { query, type, limit: pagination.limit, offset: pagination.offset };
}

export async function readJsonBody(request, maxBytes = 8192) {
  const contentType = String(request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    throw gatewayError('UNSUPPORTED_CONTENT_TYPE', 415, 'Requests with a body must use application/json');
  }
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw gatewayError('REQUEST_TOO_LARGE', 413, 'The request body is too large');
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw gatewayError('REQUEST_TOO_LARGE', 413, 'The request body is too large');
  let value;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw gatewayError('INVALID_JSON', 400, 'The request body is not valid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw gatewayError('INVALID_JSON', 400, 'The request body must be a JSON object');
  }
  return value;
}

