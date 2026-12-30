import { gatewayError } from './errors.js';

export function createCorsPolicy(origins) {
  const allowed = new Set(Array.isArray(origins) ? origins : []);

  function assertOrigin(request) {
    const browserOrigin = String(request.headers.get('origin') || '');
    const extensionOrigin = String(request.headers.get('x-mineradio-extension-origin') || '');
    if (browserOrigin && extensionOrigin && browserOrigin !== extensionOrigin) {
      throw gatewayError('ORIGIN_FORBIDDEN', 403, 'The request origin does not match its extension attestation');
    }
    const origin = browserOrigin || extensionOrigin;
    if (!origin || !allowed.has(origin)) throw gatewayError('ORIGIN_FORBIDDEN', 403, 'The request origin is not allowed');
    return origin;
  }

  function headers(origin) {
    if (!allowed.has(origin)) throw gatewayError('ORIGIN_FORBIDDEN', 403, 'The response origin is not allowed');
    return new Headers({
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type, X-MineRadio-CSRF, X-MineRadio-Extension-Origin',
      'access-control-max-age': '600',
      vary: 'Origin',
    });
  }

  return Object.freeze({ assertOrigin, headers });
}
