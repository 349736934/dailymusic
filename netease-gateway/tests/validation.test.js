import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePagination, parsePlaylistId, parseSearch, parseTrackId, readJsonBody } from '../src/validation.js';

test('opaque provider identifiers accept bounded official IDs but reject path and control injection', () => {
  assert.equal(parseTrackId('123456789'), '123456789');
  assert.equal(parseTrackId('0123456789abcdef0123456789abcdef'), '0123456789abcdef0123456789abcdef');
  assert.equal(parsePlaylistId('playlist_01-safe'), 'playlist_01-safe');
  for (const value of ['', '../secret', 'a/b', 'line\nbreak', 'x'.repeat(129)]) {
    assert.throws(() => parseTrackId(value), (error) => error.code === 'INVALID_TRACK_ID' && error.status === 400);
  }
});

test('search preserves Unicode user input while bounding type, limit, and offset', () => {
  const parsed = parseSearch(new URL('https://gateway.test/api/netease/search?q=%E5%91%A8%E6%9D%B0%E4%BC%A6%20Live&type=song&limit=25&offset=50'));

  assert.deepEqual(parsed, { query: '周杰伦 Live', type: 'song', limit: 25, offset: 50 });
  assert.throws(() => parseSearch(new URL('https://gateway.test/api/netease/search')), (error) => error.code === 'INVALID_SEARCH');
  assert.throws(() => parseSearch(new URL('https://gateway.test/api/netease/search?q=x&type=script')), (error) => error.code === 'INVALID_SEARCH_TYPE');
  assert.throws(() => parseSearch(new URL('https://gateway.test/api/netease/search?q=x&limit=51')), (error) => error.code === 'INVALID_PAGINATION');
  assert.throws(() => parseSearch(new URL(`https://gateway.test/api/netease/search?q=${'x'.repeat(201)}`)), (error) => error.code === 'INVALID_SEARCH');
});

test('pagination clamps no values and rejects numbers outside the public contract', () => {
  assert.deepEqual(parsePagination(new URL('https://gateway.test/x?limit=100&offset=10000')), { limit: 100, offset: 10000 });
  assert.deepEqual(parsePagination(new URL('https://gateway.test/x')), { limit: 50, offset: 0 });
  for (const query of ['limit=0', 'limit=101', 'offset=-1', 'offset=10001', 'limit=1.5']) {
    assert.throws(() => parsePagination(new URL(`https://gateway.test/x?${query}`)), (error) => error.code === 'INVALID_PAGINATION');
  }
});

test('JSON bodies require the correct content type and remain below 8 KiB', async () => {
  const request = new Request('https://gateway.test/api/netease/auth/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"locale":"zh-CN"}',
  });
  assert.deepEqual(await readJsonBody(request), { locale: 'zh-CN' });

  const wrongType = new Request('https://gateway.test/x', { method: 'POST', body: '{}' });
  await assert.rejects(readJsonBody(wrongType), (error) => error.code === 'UNSUPPORTED_CONTENT_TYPE' && error.status === 415);

  const oversized = new Request('https://gateway.test/x', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: 'x'.repeat(8192) }),
  });
  await assert.rejects(readJsonBody(oversized), (error) => error.code === 'REQUEST_TOO_LARGE' && error.status === 413);
});

