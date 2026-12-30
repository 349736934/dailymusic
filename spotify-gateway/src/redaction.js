const SENSITIVE_KEY = /(authorization|bearer|cookie|token|secret|client.?id|code|verifier|challenge|state|csrf|session|account|profile|email|phone|display.?name|avatar)/i;

function cleanString(value) {
  return String(value)
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [REDACTED]')
    .replace(/(__Host-)?daily_music_spotify=[^;\s]+/gi, '$1daily_music_spotify=[REDACTED]')
    .replace(/([?&](?:code|state)=)[^&\s]+/gi, '$1[REDACTED]');
}

export function redact(value, seen = new WeakSet()) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return cleanString(value);
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[REDACTED:CYCLE]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));
  const output = {};
  for (const [key, item] of Object.entries(value)) output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redact(item, seen);
  return output;
}
