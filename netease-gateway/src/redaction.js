const SENSITIVE_KEY = /(authorization|cookie|token|secret|private.?key|app.?id|csrf|session|profile|account|email|phone|nickname|display.?name|avatar)/i;

function redactString(value) {
  return String(value)
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [REDACTED]')
    .replace(/(__Host-)?mineradio_netease=[^;\s]+/gi, '$1mineradio_netease=[REDACTED]');
}

export function redact(value, seen = new WeakSet()) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[REDACTED:CYCLE]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redact(item, seen);
  }
  return output;
}
