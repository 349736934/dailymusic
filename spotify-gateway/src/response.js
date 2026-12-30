import { GatewayError } from './errors.js';

function secureHeaders(headers) {
  const result = new Headers(headers || {});
  result.set('content-type', 'application/json; charset=utf-8');
  result.set('cache-control', 'no-store, max-age=0');
  result.set('pragma', 'no-cache');
  result.set('x-content-type-options', 'nosniff');
  result.set('referrer-policy', 'no-referrer');
  return result;
}

export function jsonResponse(value, status = 200, headers) {
  return new Response(JSON.stringify(value), { status, headers: secureHeaders(headers) });
}

export function success(data, status = 200, headers) {
  return jsonResponse({ ok: true, data }, status, headers);
}

export function failure(error, headers) {
  const known = error instanceof GatewayError;
  return jsonResponse({
    ok: false,
    error: {
      code: known ? error.code : 'INTERNAL_ERROR',
      message: known ? error.publicMessage : 'The Spotify gateway could not complete the request',
      retryable: known && error.retryable === true,
    },
  }, known ? error.status : 500, headers);
}
