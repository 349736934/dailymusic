import { gatewayError } from './errors.js';

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createCsrfToken(cryptoImpl = globalThis.crypto) {
  if (typeof cryptoImpl?.getRandomValues !== 'function') throw gatewayError('CONFIG_INVALID', 500, 'Secure random generation is required');
  return bytesToHex(cryptoImpl.getRandomValues(new Uint8Array(24)));
}

function timingSafeEqual(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return difference === 0;
}

export function assertCsrf(request, session) {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return true;
  const expected = String(session?.csrf || '');
  const received = String(request.headers.get('x-mineradio-csrf') || '');
  if (!expected || !received || !timingSafeEqual(received, expected)) {
    throw gatewayError('CSRF_INVALID', 403, 'The request could not be verified');
  }
  return true;
}
