'use strict';
// Lyrics files as people really have them: every common encoding, and every way of writing times.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { decodeBytes, repair } = require('../chrome-extension-src/lyrics/text-decode.js');

const parser = vm.createContext({ console, setTimeout, clearTimeout, window: {}, document: { getElementById() { return null; } }, cloneLyricLines: (lines) => JSON.parse(JSON.stringify(lines)), normalizeStageLyricText: (text) => String(text || '').trim() });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/modules/06-lyrics/00-lyrics-fetch-parse.js'), 'utf8'), parser);
const parse = (text) => JSON.parse(JSON.stringify(parser.parseLyricText(text)));
const brief = (text) => parse(text).map((line) => [Math.round(line.t * 100) / 100, line.text]);

// Made with Python's codecs: [the file in base64, its text].
const FILES = {
  "gbk": ["WzAwOjAxLjAwXbSwzeLPwtfF0+oKWzAwOjA1LjAwXc7Sz+vE47XEyrG68gpbMDA6MDkuMDBdvs2/tL+0zOy/1Q==", "[00:01.00]窗外下着雨\n[00:05.00]我想你的时候\n[00:09.00]就看看天空"],
  "big5": ["WzAwOjAxLjAwXbWhpX6kVbXbq0IKWzAwOjA1LjAwXafat1GnQaq6rsmt1ApbMDA6MDkuMDBdtE6s3azdpNGqxQ==", "[00:01.00]窗外下著雨\n[00:05.00]我想你的時候\n[00:09.00]就看看天空"],
  "shift_jis": ["WzAwOjAxLjAwXZaygsiC54LOgseC6oLZgscKWzAwOjA1LjAwXYLmgqmCwYK9gsWCtYLlgqQ=", "[00:01.00]夢ならばどれほど\n[00:05.00]よかったでしょう"],
  "euc_kr": ["WzAwOjAxLjAwXbPKwMcgwMy4p8C7ClswMDowNS4wMF260revILq7tNk=", "[00:01.00]너의 이름을\n[00:05.00]불러 본다"],
  "utf-16": ["//5bADAAMAA6ADAAMQAuADAAMABdAJd6FlkKAFsAMAAwADoAMAA1AC4AMAAwAF0AKVl6eg==", "[00:01.00]窗外\n[00:05.00]天空"],
  "utf-16-le": ["WwAwADAAOgAwADEALgAwADAAXQCXehZZCgBbADAAMAA6ADAANQAuADAAMABdAClZeno=", "[00:01.00]窗外\n[00:05.00]天空"],
  "utf-8-sig": ["77u/WzAwOjAxLjAwXeeql+Wklg==", "[00:01.00]窗外"],
  "utf-8": ["WzAwOjAxLjAwXeeql+Wklg==", "[00:01.00]窗外"],
  "cp1252": ["WzAwOjAxLjAwXUTpauAgdnUsIGplIHSSYWkgdnVlClswMDowNS4wMF1P+SBlcy10dQ==", "[00:01.00]Déjà vu, je t’ai vue\n[00:05.00]Où es-tu"],
};

for (const [encoding, [data, text]] of Object.entries(FILES)) {
  test(`a lyrics file in ${encoding} is readable`, () => assert.equal(decodeBytes(Buffer.from(data, 'base64')), text));
}

test('GBK and UTF-8 tags with the wrong label are put right', () => {
  const mislabelled = (base64) => Buffer.from(base64, 'base64').toString('latin1');
  assert.equal(repair(mislabelled('x+fM7A==')), '晴天');
  assert.equal(repair(mislabelled('1ty93MLX')), '周杰伦');
  assert.equal(repair(mislabelled('uvPAtCAtIMH1yPTTog==')), '后来 - 刘若英');
  assert.equal(repair(Buffer.from('[00:01.00]晴天', 'utf8').toString('latin1')), '[00:01.00]晴天');
  assert.equal(repair('Señorita – Beyoncé'), 'Señorita – Beyoncé');
});

test('every way of writing a time is read', () => {
  assert.deepEqual(brief('[00:01.50]a\n[00:02:50]b\n[00:03]c\n[00:04.123]d\n[100:05.00]e'), [[1.5, 'a'], [2.5, 'b'], [3, 'c'], [4.12, 'd'], [6005, 'e']]);
  assert.deepEqual(brief('[00:10.00][00:30.00]chorus\r\n[00:20.00]verse\r[00:40.00]end'), [[10, 'chorus'], [20, 'verse'], [30, 'chorus'], [40, 'end']]);
  assert.deepEqual(brief('[ti:x]\n[offset:+500]\n[00:01.00]sooner'), [[0.5, 'sooner']]);
  assert.deepEqual(brief('[offset:-500]\n[00:01.00]later &amp; Don&apos;t'), [[1.5, "later & Don't"]]);
});

test('word times are kept, and never shown as text', () => {
  for (const text of ['[00:12.00]<00:12.00>Hello <00:12.80>there <00:13.40>', '[00:12.00]Hello [00:12.80]there[00:13.40]']) {
    const [line, ...rest] = parse(text);
    assert.equal(rest.length, 0);
    assert.equal(line.text, 'Hello there');
    assert.deepEqual(line.words.map((word) => [word.t, line.text.slice(word.c0, word.c1)]), [[12, 'Hello '], [12.8, 'there']]);
    assert.ok(Math.abs(line.words[1].d - 0.6) < 0.01);
  }
  assert.deepEqual(brief('[00:10.00]First line[00:15.00]Second line'), [[10, 'First line'], [15, 'Second line']], 'whole lines on one row stay separate');
  assert.equal(parser.parseLyricResponseToOriginalState({}, { lyric: '[00:12.00]<00:12.00>Hello <00:12.80>there' }).hasNativeKaraoke, true);
});

test('a translation with the same time belongs to its line, and two voices are both shown', () => {
  const lines = parse('[00:01.00]Hello from the other side\n[00:01.00]来自另一边的问候\n[00:05.00]I must have called\n[00:05.00]我一定打过\n[00:09.00]Outro');
  assert.deepEqual(lines.map((line) => [line.text, line.translation || '']), [['Hello from the other side', '来自另一边的问候'], ['I must have called', '我一定打过'], ['Outro', '']]);
  assert.deepEqual(brief('[00:01.00]You\n[00:01.00](and me)\n[00:03.00]Together\n[00:03.00]Together'), [[1, 'You (and me)'], [3, 'Together']]);
});

test('an empty timed line ends the line before it', () => {
  const [first, second] = parse('[00:01.00]sung\n[00:04.00]\n[00:20.00]after the break');
  assert.equal(first.duration, 3);
  assert.equal(first.stop, undefined);
  assert.equal(second.t, 20);
});
