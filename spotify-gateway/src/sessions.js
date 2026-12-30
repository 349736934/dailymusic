import { gatewayError } from './errors.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SESSION_ID = /^[A-Za-z0-9_-]{32,128}$/;

export function createMemorySessionBackend() {
  const values = new Map();
  return Object.freeze({
    async get(id) { return values.get(id) || null; },
    async put(id, value) { values.set(id, String(value)); },
    async delete(id) { values.delete(id); },
    inspect(id) { return values.get(id) || ''; },
  });
}

export function createVercelBlobSessionBackend(blob) {
  if (!blob || !['get', 'put', 'del'].every((name) => typeof blob[name] === 'function')) {
    throw gatewayError('CONFIG_INVALID', 500, 'A private Vercel Blob adapter is required');
  }
  const pathname = (id) => `daily-music/spotify-sessions/${id}.bin`;
  return Object.freeze({
    async get(id) {
      const result = await blob.get(pathname(id), { access: 'private', useCache: false });
      if (!result || result.statusCode === 404) return null;
      if (result.statusCode !== 200 || !result.stream) throw gatewayError('SESSION_STORE_UNAVAILABLE', 503, 'The session store is unavailable', true);
      const chunks = [];
      let size = 0;
      for await (const chunk of result.stream) {
        size += chunk.length;
        if (size > 64 * 1024) throw gatewayError('SESSION_INVALID', 401, 'The session is invalid');
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks).toString('utf8');
    },
    async put(id, value) {
      await blob.put(pathname(id), String(value), {
        access: 'private', addRandomSuffix: false, allowOverwrite: true,
        cacheControlMaxAge: 60, contentType: 'application/octet-stream',
      });
    },
    async delete(id) { await blob.del(pathname(id)); },
  });
}

function randomId(cryptoImpl) {
  return Buffer.from(cryptoImpl.getRandomValues(new Uint8Array(32))).toString('base64url');
}

export function createEncryptedSessionStore(options = {}) {
  const secret = String(options.secret || '');
  const backend = options.backend;
  const cryptoImpl = options.crypto || globalThis.crypto;
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  if (secret.length < 32 || secret.length > 4096 || !backend || !cryptoImpl?.subtle || typeof cryptoImpl.getRandomValues !== 'function') {
    throw gatewayError('CONFIG_INVALID', 500, 'Encrypted session storage is not configured safely');
  }
  const keyPromise = cryptoImpl.subtle.digest('SHA-256', encoder.encode(secret))
    .then((digest) => cryptoImpl.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']));

  async function seal(id, payload, expiresAt) {
    if (!SESSION_ID.test(id) || !Number.isFinite(expiresAt) || expiresAt <= clock()) throw gatewayError('SESSION_INVALID', 401, 'The session is invalid');
    const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
    const plaintext = encoder.encode(JSON.stringify({ version: 1, id, expiresAt, payload }));
    const ciphertext = new Uint8Array(await cryptoImpl.subtle.encrypt({ name: 'AES-GCM', iv }, await keyPromise, plaintext));
    await backend.put(id, `${Buffer.from(iv).toString('base64url')}.${Buffer.from(ciphertext).toString('base64url')}`);
  }

  async function open(id, stored) {
    try {
      if (!SESSION_ID.test(id) || typeof stored !== 'string' || stored.length > 64 * 1024) return null;
      const [ivText, cipherText, extra] = stored.split('.');
      if (!ivText || !cipherText || extra) return null;
      const iv = Buffer.from(ivText, 'base64url');
      const ciphertext = Buffer.from(cipherText, 'base64url');
      const plaintext = await cryptoImpl.subtle.decrypt({ name: 'AES-GCM', iv }, await keyPromise, ciphertext);
      const envelope = JSON.parse(decoder.decode(plaintext));
      if (envelope?.version !== 1 || envelope.id !== id || !Number.isFinite(envelope.expiresAt) || !envelope.payload || typeof envelope.payload !== 'object') return null;
      if (clock() >= envelope.expiresAt) { await backend.delete(id); return null; }
      return { payload: envelope.payload, expiresAt: envelope.expiresAt };
    } catch { return null; }
  }

  return Object.freeze({
    async create(payload, expiresAt) { const id = randomId(cryptoImpl); await seal(id, payload, expiresAt); return id; },
    async read(id) {
      const normalized = String(id || '');
      if (!SESSION_ID.test(normalized)) return null;
      const opened = await open(normalized, await backend.get(normalized));
      return opened?.payload || null;
    },
    async write(id, payload, expiresAt) { await seal(String(id || ''), payload, expiresAt); return id; },
    async delete(id) { if (SESSION_ID.test(String(id || ''))) await backend.delete(String(id)); },
  });
}

export function serializeSessionCookie(id, options = {}) {
  const production = options.production !== false;
  const name = production ? '__Host-daily_music_spotify' : 'daily_music_spotify';
  const maxAge = Math.max(1, Math.floor(Number(options.maxAgeSeconds) || 86400));
  return [`${name}=${encodeURIComponent(String(id || ''))}`, 'Path=/', `Max-Age=${maxAge}`, 'HttpOnly', production ? 'Secure' : '', production ? 'SameSite=None' : 'SameSite=Lax'].filter(Boolean).join('; ');
}

export function serializeSessionCookieClear(options = {}) {
  const production = options.production !== false;
  const name = production ? '__Host-daily_music_spotify' : 'daily_music_spotify';
  return [`${name}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', production ? 'Secure' : '', production ? 'SameSite=None' : 'SameSite=Lax'].filter(Boolean).join('; ');
}
