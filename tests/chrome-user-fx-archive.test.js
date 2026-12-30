'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(appRoot, 'public/js/modules/07-fx/00-preset-archive-data.js'), 'utf8');

function extractFunction(name) {
  const marker = `function ${name}(`;
  const start = source.lastIndexOf(marker);
  assert.notEqual(start, -1, `missing ${name}`);
  const opening = source.indexOf('{', start);
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = opening; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') { quote = character; continue; }
    if (character === '{') depth += 1;
    if (character === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`unterminated ${name}`);
}

function definitionCount(name) {
  return (source.match(new RegExp(`function ${name}\\(`, 'g')) || []).length;
}

test('User FX Archive has one canonical implementation for every mutating operation', () => {
  for (const name of [
    'renderUserFxArchives', 'saveUserFxArchive', 'applyUserFxArchive',
    'renameUserFxArchive', 'commitUserFxArchiveRename', 'cancelUserFxArchiveRename',
  ]) assert.equal(definitionCount(name), 1, `${name} is shadowed by a duplicate implementation`);
});

test('User FX JSON export preserves custom names and snapshots without conflating built-in presets', () => {
  const context = {
    Date: { now() { return 1724198400000; } },
    USER_FX_ARCHIVE_EXPORT_TYPE: 'mineradio-user-fx-archive',
    USER_FX_ARCHIVE_SCHEMA: 1,
  };
  vm.createContext(context);
  vm.runInContext(`${extractFunction('userFxArchiveExportPayload')}\nthis.exportPayload = userFxArchiveExportPayload;`, context);
  const snapshot = { preset: 7, visualPresetSchema: 'skull-preset-v2', visualTintColor: '#123456' };
  const payload = context.exportPayload({ name: 'Ryan — Deep Blue Topography', savedAt: 1724198300000, snapshot });
  assert.equal(payload.type, 'mineradio-user-fx-archive');
  assert.equal(payload.schema, 1);
  assert.equal(payload.name, 'Ryan — Deep Blue Topography');
  assert.deepEqual(payload.snapshot, snapshot);
  assert.equal(payload.snapshot.preset, 7);
});

test('User FX runtime exposes a read-only persistence report for generated Chrome QA', () => {
  assert.match(source, /window\.MineRadioUserFxQA\s*=\s*Object\.freeze/);
  assert.match(source, /storageKey:\s*USER_FX_ARCHIVE_STORE_KEY/);
  assert.match(source, /uniqueShareKeys:/);
});

