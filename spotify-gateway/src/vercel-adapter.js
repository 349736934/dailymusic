const MAX_BODY_BYTES = 16 * 1024;

function headersFromIncoming(incoming) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers || {})) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value != null) headers.set(name, value);
  }
  return headers;
}

async function bodyFromIncoming(incoming) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(String(incoming.method || 'GET').toUpperCase())) return undefined;
  const chunks = [];
  let size = 0;
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('REQUEST_TOO_LARGE');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function createVercelHandler(gateway) {
  return async function handler(incoming, outgoing) {
    try {
      const forwardedPath = typeof incoming.query?.path === 'string' ? incoming.query.path : '';
      const originalUrl = forwardedPath || incoming.url || '/';
      const queryIndex = originalUrl.indexOf('?');
      const originalQuery = queryIndex >= 0 ? originalUrl.slice(queryIndex + 1) : '';
      const forwardedQuery = new URLSearchParams(incoming.query || {});
      forwardedQuery.delete('path');
      const query = originalQuery || forwardedQuery.toString();
      const pathname = queryIndex >= 0 ? originalUrl.slice(0, queryIndex) : originalUrl;
      const request = new Request(`https://spotify-gateway.invalid${pathname}${query ? `?${query}` : ''}`, {
        method: incoming.method,
        headers: headersFromIncoming(incoming),
        body: await bodyFromIncoming(incoming),
      });
      const response = await gateway.handle(request);
      outgoing.statusCode = response.status;
      for (const [name, value] of response.headers) outgoing.setHeader(name, value);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.statusCode = 500;
      outgoing.setHeader('content-type', 'application/json; charset=utf-8');
      outgoing.setHeader('cache-control', 'no-store');
      outgoing.end(JSON.stringify({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'The Spotify gateway could not complete the request', retryable: false } }));
    }
  };
}
