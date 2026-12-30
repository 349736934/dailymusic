import { gatewayError } from './errors.js';

const OPAQUE_ID = /^[A-Za-z0-9]{1,128}$/;
const SEARCH_TYPES = new Map([['song', 'track'], ['track', 'track'], ['album', 'album'], ['artist', 'artist'], ['playlist', 'playlist']]);

function integer(url, name, fallback, minimum, maximum) {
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
  return {
    limit: integer(url, 'limit', options.defaultLimit || 20, 1, options.maximumLimit || 50),
    offset: integer(url, 'offset', 0, 0, options.maximumOffset || 100000),
  };
}

export function parseSearch(url) {
  const query = String(url.searchParams.get('q') || '').trim();
  if (!query || query.length > 200) throw gatewayError('INVALID_SEARCH', 400, 'Search text must contain 1 to 200 characters');
  const requestedType = String(url.searchParams.get('type') || 'song');
  const type = SEARCH_TYPES.get(requestedType);
  if (!type) throw gatewayError('INVALID_SEARCH_TYPE', 400, 'Search type is not supported');
  return { query, type, ...parsePagination(url, { defaultLimit: 5, maximumLimit: 10 }) };
}

export function parsePlaylistId(value) {
  const id = String(value || '').trim();
  if (!OPAQUE_ID.test(id)) throw gatewayError('INVALID_PLAYLIST_ID', 400, 'The playlist identifier is invalid');
  return id;
}

export async function readJsonBody(request, options = {}) {
  const maxBytes = Number(options.maxBytes) || 8192;
  if (!String(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
    throw gatewayError('UNSUPPORTED_CONTENT_TYPE', 415, 'Requests with a body must use application/json');
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw gatewayError('REQUEST_TOO_LARGE', 413, 'The request body is too large');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw gatewayError('REQUEST_TOO_LARGE', 413, 'The request body is too large');
  let value;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw gatewayError('INVALID_JSON', 400, 'The request body is not valid JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw gatewayError('INVALID_JSON', 400, 'The request body must be a JSON object');
  return value;
}
