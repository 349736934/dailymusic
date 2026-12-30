const MAX_BODY_BYTES = 16 * 1024;

function failureBody(code, message) {
  return Buffer.from(JSON.stringify({ ok: false, error: { code, message, retryable: false } }), 'utf8');
}

function normalizedPath(request) {
  const pathValue = request?.query?.path;
  let value;
  if (Array.isArray(pathValue)) value = pathValue.map((part) => String(part || '')).join('/');
  else if (pathValue != null) value = String(pathValue);
  else value = new URL(String(request?.url || '/'), 'https://gateway.invalid').pathname;
  if (!value.startsWith('/')) value = `/${value}`;
  return value.replace(/[\u0000-\u001f\u007f]/g, '');
}

function requestHeaders(value) {
  const headers = new Headers();
  for (const [name, raw] of Object.entries(value || {})) {
    if (Array.isArray(raw)) raw.forEach((item) => headers.append(name, String(item)));
    else if (raw != null) headers.set(name, String(raw));
  }
  return headers;
}

function requestBody(request) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || request?.body == null) return undefined;
  let body;
  if (Buffer.isBuffer(request.body) || request.body instanceof Uint8Array) body = Buffer.from(request.body);
  else if (typeof request.body === 'string') body = Buffer.from(request.body, 'utf8');
  else body = Buffer.from(JSON.stringify(request.body), 'utf8');
  if (body.length > MAX_BODY_BYTES) return null;
  return body;
}

function setResponseHeaders(response, headers) {
  const cookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const [name, value] of headers.entries()) {
    if (name.toLowerCase() !== 'set-cookie') response.setHeader(name, value);
  }
  if (cookies.length) response.setHeader('set-cookie', cookies);
}

function send(response, status, headers, body) {
  if (typeof response.status === 'function') response.status(status);
  else response.statusCode = status;
  if (headers) setResponseHeaders(response, headers);
  response.end(body);
}

export function createVercelHandler(gateway) {
  if (!gateway || typeof gateway.handle !== 'function') throw new TypeError('A Fetch-compatible gateway is required');
  return async function handler(incoming, outgoing) {
    try {
      const body = requestBody(incoming);
      if (body === null) {
        send(outgoing, 413, new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
          failureBody('REQUEST_TOO_LARGE', 'The request body is too large'));
        return;
      }
      const request = new Request(`https://gateway.invalid${normalizedPath(incoming)}`, {
        method: String(incoming?.method || 'GET').toUpperCase(),
        headers: requestHeaders(incoming?.headers),
        body,
      });
      const response = await gateway.handle(request);
      const responseBody = Buffer.from(await response.arrayBuffer());
      send(outgoing, response.status, response.headers, responseBody);
    } catch {
      send(outgoing, 500, new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
        failureBody('INTERNAL_ERROR', 'The gateway could not complete the request'));
    }
  };
}
