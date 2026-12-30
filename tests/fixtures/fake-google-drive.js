'use strict';
// An in-memory Google Drive (appDataFolder only) with requests that can be held open, so tests can
// sign out at any moment. Behaves like fetch: honours AbortSignal and answers 401 to old tokens.
function createFakeDrive() {
  const files = new Map();
  const sessions = new Map();
  const drive = { files, log: [], tokens: new Set(), holds: [], fail: null, offline: false };
  let serial = 0;
  const json = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
  const abortError = () => new DOMException('Aborted', 'AbortError');

  // Hold the next request matching `match` until release() is called.
  drive.hold = (match) => {
    const hold = { match, seen: null, release: null };
    hold.reached = new Promise((resolve) => { hold.seen = resolve; });
    hold.open = new Promise((resolve) => { hold.release = resolve; });
    drive.holds.push(hold);
    return hold;
  };
  drive.audio = () => [...files.values()].filter((file) => file.appProperties && file.appProperties.kind === 'mineradio-audio-v1');
  drive.document = () => { const file = [...files.values()].find((entry) => entry.name === 'mineradio-local-state-v1.json'); return file && file.body ? JSON.parse(file.body) : null; };
  drive.writes = () => drive.log.filter((entry) => entry.method !== 'GET');

  drive.fetch = async (url, init = {}) => {
    const { signal } = init;
    if (signal && signal.aborted) throw abortError();
    const method = init.method || 'GET';
    const line = `${method} ${String(url).replace('https://www.googleapis.com', '').split('?')[0]}`;
    drive.log.push({ method, line, url: String(url), at: drive.log.length });
    const index = drive.holds.findIndex((hold) => hold.match.test(line));
    if (index >= 0) {
      const [hold] = drive.holds.splice(index, 1);
      hold.seen();
      await Promise.race([hold.open, new Promise((_, reject) => signal && signal.addEventListener('abort', () => reject(abortError())))]);
    }
    if (drive.offline) throw new TypeError('Failed to fetch');
    const token = String(init.headers && (init.headers.authorization || init.headers.Authorization) || '').replace('Bearer ', '');
    if (!drive.tokens.has(token)) return json({ error: { errors: [{ reason: 'authError' }] } }, 401);
    if (drive.fail) { const answer = drive.fail(line); if (answer) return answer; }
    const target = new URL(url);
    if (sessions.has(target.searchParams.get('upload_id'))) {
      const session = sessions.get(target.searchParams.get('upload_id'));
      const bytes = init.body ? Buffer.from(await init.body.arrayBuffer()) : Buffer.alloc(0);
      session.parts.push(bytes);
      const received = Buffer.concat(session.parts);
      if (received.length < session.total) return new Response(null, { status: 308, headers: { range: `bytes=0-${received.length - 1}` } });
      files.set(session.id, { id: session.id, ...session.meta, body: received, size: received.length });
      return json({ id: session.id, size: String(received.length) });
    }
    if (target.pathname === '/upload/drive/v3/files') {
      const id = `audio-${++serial}`;
      const upload = `session-${serial}`;
      sessions.set(upload, { id, meta: JSON.parse(init.body), total: Number(init.headers['x-upload-content-length']), parts: [] });
      return json({}, 200, { location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${upload}` });
    }
    if (target.pathname.startsWith('/upload/drive/v3/files/')) {
      const id = target.pathname.split('/').pop();
      files.get(id).body = String(init.body);
      return json({ id, modifiedTime: '2026-12-29T00:00:00Z' });
    }
    if (target.pathname === '/drive/v3/files' && method === 'POST') {
      const id = `document-${++serial}`;
      files.set(id, { id, ...JSON.parse(init.body), body: '' });
      return json({ id });
    }
    if (target.pathname === '/drive/v3/files') {
      const wanted = target.searchParams.get('q').includes('mineradio-audio-v1') ? drive.audio() : [...files.values()].filter((file) => file.name === 'mineradio-local-state-v1.json');
      return json({ files: wanted.map(({ body, ...file }) => file) });
    }
    const id = target.pathname.split('/').pop();
    if (!files.has(id)) return json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
    if (method === 'DELETE') { files.delete(id); return new Response(null, { status: 204 }); }
    return new Response(files.get(id).body);
  };
  return drive;
}

module.exports = { createFakeDrive };
