import { GatewayError } from './errors.js';

function responseHeaders(headers) {
  const output = new Headers(headers || {});
  output.set('content-type', 'application/json; charset=utf-8');
  output.set('cache-control', 'no-store');
  output.set('x-content-type-options', 'nosniff');
  return output;
}

export function jsonResponse(value, status = 200, headers) {
  return new Response(JSON.stringify(value), { status, headers: responseHeaders(headers) });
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
      message: known ? error.publicMessage : 'The gateway could not complete the request',
      retryable: known && error.retryable === true,
    },
  }, known ? error.status : 500, headers);
}
