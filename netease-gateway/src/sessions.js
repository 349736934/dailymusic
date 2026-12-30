import { gatewayError } from './errors.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytesToBase64Url(bytes) !== value) throw new Error('non-canonical base64url');
  return bytes;
}

export function createSessionCodec(secret, cryptoImpl = globalThis.crypto, clock = Date.now) {
  if (String(secret || '').length < 32) throw gatewayError('CONFIG_INVALID', 500, 'Session secret is too short');
  if (!cryptoImpl?.subtle || typeof cryptoImpl.getRandomValues !== 'function') throw gatewayError('CONFIG_INVALID', 500, 'Web Crypto is required');
  const keyPromise = cryptoImpl.subtle.digest('SHA-256', encoder.encode(String(secret)))
    .then((digest) => cryptoImpl.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']));

  async function seal(payload, expiresAt) {
    const expiry = Number(expiresAt);
    if (!Number.isFinite(expiry) || expiry <= clock()) throw gatewayError('SESSION_INVALID', 401, 'Session expiry is invalid');
    const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
    const plaintext = encoder.encode(JSON.stringify({ version: 1, expiresAt: expiry, payload }));
    const encrypted = new Uint8Array(await cryptoImpl.subtle.encrypt({ name: 'AES-GCM', iv }, await keyPromise, plaintext));
    const combined = new Uint8Array(iv.byteLength + encrypted.byteLength);
    combined.set(iv, 0);
    combined.set(encrypted, iv.byteLength);
    return bytesToBase64Url(combined);
  }

  async function open(token) {
    try {
      const text = String(token || '');
      if (!text || text.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('invalid token');
      const combined = base64UrlToBytes(text);
      if (combined.byteLength < 29) throw new Error('invalid token');
      const iv = combined.slice(0, 12);
      const ciphertext = combined.slice(12);
      const plaintext = await cryptoImpl.subtle.decrypt({ name: 'AES-GCM', iv }, await keyPromise, ciphertext);
      const envelope = JSON.parse(decoder.decode(plaintext));
      if (!envelope || envelope.version !== 1 || !Number.isFinite(envelope.expiresAt) || !envelope.payload || typeof envelope.payload !== 'object') {
        throw new Error('invalid envelope');
      }
      if (clock() >= envelope.expiresAt) throw gatewayError('SESSION_EXPIRED', 401, 'The session has expired');
      return envelope.payload;
    } catch (error) {
      if (error?.code === 'SESSION_EXPIRED') throw error;
      throw gatewayError('SESSION_INVALID', 401, 'The session is invalid');
    }
  }

  return Object.freeze({ seal, open });
}

function cookieName(production) {
  return production ? '__Host-mineradio_netease' : 'mineradio_netease';
}

export function serializeSessionCookie(token, options = {}) {
  const production = options.production !== false;
  const maxAge = Math.max(1, Math.floor(Number(options.maxAgeSeconds) || 900));
  const attributes = [
    `${cookieName(production)}=${encodeURIComponent(String(token || ''))}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    production ? 'Secure' : '',
    production ? 'SameSite=None' : 'SameSite=Lax',
  ].filter(Boolean);
  return attributes.join('; ');
}

export function serializeSessionCookieClear(options = {}) {
  const production = options.production !== false;
  return [
    `${cookieName(production)}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    production ? 'Secure' : '',
    production ? 'SameSite=None' : 'SameSite=Lax',
  ].filter(Boolean).join('; ');
}
