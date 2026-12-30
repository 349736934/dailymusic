'use strict';
// The packaged tag reader, on a small tagged file of every format the store listing names, and on damaged files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, self: window, console, Blob, File, ReadableStream, TextDecoder, TextEncoder, URL, setTimeout, clearTimeout, queueMicrotask, performance, crypto, structuredClone, AbortController, DOMException, DecompressionStream, Uint8Array, ArrayBuffer, DataView });
vm.runInContext(fs.readFileSync(path.join(root, 'chrome-extension/metadata.bundle.js'), 'utf8'), context);
window.MineRadioTextDecode = require('../chrome-extension-src/lyrics/text-decode.js');
const { parseBlob } = window.MineradioMetadata;
const library = fs.readFileSync(path.join(root, 'chrome-extension-src/extension-local.js'), 'utf8');
const readableTag = vm.runInContext(`(${/function readableTag\(value\) \{[\s\S]*?\n  \}/.exec(library)[0]})`, context);
const TYPES = { mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav' };

for (const [format, type] of Object.entries(TYPES)) {
  test(`reads tags, length and artwork from ${format}`, async () => {
    const bytes = fs.readFileSync(path.join(root, 'tests/fixtures/tags', `song.${format}`));
    const { common, format: info } = await parseBlob(new Blob([bytes], { type }), { duration: true });
    assert.equal(readableTag(common.title), '晴天之歌');
    assert.equal(common.artist, 'Test_Artist');
    assert.equal(common.album, 'Tagged_Album');
    assert.equal(common.track.no, 3);
    assert.ok(Math.abs(info.duration - 1.5) < 0.12, `length ${info.duration}`);
    if (['mp3', 'flac', 'm4a'].includes(format)) assert.ok(common.picture[0].data.length > 100);
  });
  test(`a cut or damaged ${format} never hangs`, { timeout: 10000 }, async () => {
    const bytes = fs.readFileSync(path.join(root, 'tests/fixtures/tags', `song.${format}`));
    for (const part of [0, 7, 64, 300, Math.floor(bytes.length / 2)]) await parseBlob(new Blob([bytes.subarray(0, part)], { type })).catch(() => {});
    for (let at = 8; at < 400; at += 13) {
      const broken = Buffer.from(bytes);
      broken.fill(at % 2 ? 0 : 255, at, at + 5);
      await parseBlob(new Blob([broken], { type })).catch(() => {});
    }
  });
}

test('an MP4 whose sample entry claims no size is refused instead of hanging the tab', { timeout: 10000 }, async () => {
  const bytes = Buffer.from(fs.readFileSync(path.join(root, 'tests/fixtures/tags/song.m4a')));
  const at = bytes.indexOf('mp4a') - 4;
  assert.ok(at > 0);
  bytes.writeUInt32BE(0, at);
  await parseBlob(new Blob([bytes], { type: 'audio/mp4' })).catch(() => {});
});

test('mislabelled UTF-8 names are put right and ordinary accents are left alone', () => {
  assert.equal(readableTag(Buffer.from('晴天', 'utf8').toString('latin1')), '晴天');
  for (const name of ['Beyoncé', 'Motörhead', 'Sigur Rós', '周杰伦', 'Plain', '', 'Ænima', 'Mötley Crüe', 'ÀÉÈÙ', 'Déjà vu', 'Où êtes-vous', 'Ça ira', 'Rosé']) assert.equal(readableTag(name), name);
});
