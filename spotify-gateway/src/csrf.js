import { gatewayError } from './errors.js';

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createCsrfToken(cryptoImpl = globalThis.crypto) {
  if (typeof cryptoImpl?.getRandomValues !== 'function') throw gatewayError('CONFIG_INVALID', 500, 'Secure random generation is required');
  return toHex(cryptoImpl.getRandomValues(new Uint8Array(24)));
}

function constantTimeEqual(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export function assertCsrf(request, session) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
  const received = request.headers.get('x-mineradio-csrf');
  if (!session?.csrf || !received || !constantTimeEqual(session.csrf, received)) {
    throw gatewayError('CSRF_INVALID', 403, 'The request could not be verified');
  }
  return true;
}
