import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('Vercel routes only health and the fixed Spotify namespace', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const sources = config.rewrites.map((item) => item.source);
  assert.deepEqual(sources, ['/health', '/api/health', '/api/spotify/:path*']);
  assert.match(String(config.functions['api/gateway.js'].includeFiles), /node_modules/);
  assert.equal(config.outputDirectory, 'public');
  assert.equal(fs.readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8'), 'User-agent: *\nDisallow: /\n');
});
