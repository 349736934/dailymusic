'use strict';

// Inert in the gateway. Only the bounded `commands` child enables this role.
// Never record request URLs, paths, headers, bodies, or exception messages.
const fs = require('node:fs');
const path = require('node:path');
const dc = require('node:diagnostics_channel');
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'OTHER']);
const HOSTS = new Set(['LOOPBACK', 'NETEASE_163', 'NETEASE_126', 'NETEASE_CORP', 'EXTERNAL', 'INVALID']);
const OUTCOMES = new Set(['HTTP_1XX', 'HTTP_2XX', 'HTTP_3XX', 'HTTP_4XX', 'HTTP_5XX', 'HTTP_OTHER', 'NETWORK_ERROR']);

function normalizeTrace(input) {
  const events = Array.isArray(input?.events) ? input.events : [];
  return Object.freeze({ version: 1, events: Object.freeze(events.slice(0, 32).flatMap((event) => {
    if (!event || !['fetch', 'http', 'https'].includes(event.transport) || !HOSTS.has(event.hostClass)
      || !METHODS.has(event.method) || !OUTCOMES.has(event.outcome)) return [];
    return [Object.freeze({ transport: event.transport, hostClass: event.hostClass, method: event.method, outcome: event.outcome })];
  })) });
}

function hostClass(value) {
  try {
    const host = new URL(String(value)).hostname.toLowerCase();
    if (['localhost', '127.0.0.1', '[::1]'].includes(host)) return 'LOOPBACK';
    for (const [suffix, category] of [['163.com', 'NETEASE_163'], ['126.net', 'NETEASE_126'], ['netease.com', 'NETEASE_CORP']]) {
      if (host === suffix || host.endsWith('.' + suffix)) return category;
    }
    return 'EXTERNAL';
  } catch { return 'INVALID'; }
}

if (process.env.MINERADIO_NCM_DIAGNOSTIC_ROLE === 'contract') {
  const destination = String(process.env.MINERADIO_NCM_DIAGNOSTIC_PATH || '');
  const events = [];
  function save() {
    if (!path.isAbsolute(destination)) return;
    try { fs.writeFileSync(destination, JSON.stringify(normalizeTrace({ events })), { mode: 0o600 }); } catch { /* diagnostic failure cannot alter the CLI */ }
  }
  function record(transport, origin, method, status) {
    if (events.length >= 32) return;
    const verb = String(method || 'GET').toUpperCase();
    const group = Math.floor(Number(status) / 100);
    events.push({ transport, hostClass: hostClass(origin), method: METHODS.has(verb) ? verb : 'OTHER',
      outcome: status == null ? 'NETWORK_ERROR' : (group >= 1 && group <= 5 ? `HTTP_${group}XX` : 'HTTP_OTHER') });
    save();
  }
  // Undici diagnostics observe fetch without replacing or consuming a response.
  dc.channel('undici:request:headers').subscribe(({ request, response }) => record('fetch', request.origin, request.method, response.statusCode));
  dc.channel('undici:request:error').subscribe(({ request }) => record('fetch', request.origin, request.method, null));
  for (const protocol of ['http', 'https']) {
    const transport = require('node:' + protocol);
    const original = transport.request;
    transport.request = function (...args) {
      const request = Reflect.apply(original, this, args);
      let completed = false;
      function finish(status) {
        if (completed) return;
        completed = true;
        record(protocol, `${protocol}://${request.host || ''}`, request.method, status);
      }
      request.once('response', (response) => finish(response.statusCode));
      request.once('error', () => finish(null));
      return request;
    };
  }
  save();
}

module.exports = { normalizeTrace };
