'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('provider architecture documents and the donor audit remain present', () => {
  for (const relativePath of [
    'docs/mineradio-provider-audit.md',
    'docs/plans/2026-08-26-unified-music-provider-design.md',
    'docs/plans/2026-08-26-unified-music-provider-implementation.md',
    'docs/mineradio-migration-map.md',
  ]) {
    assert.equal(fs.existsSync(path.join(root, relativePath)), true, relativePath);
    assert.ok(read(relativePath).length > 500, relativePath);
  }
});

test('migration rows preserve provenance, decisions, and test ownership', () => {
  const source = read('docs/mineradio-migration-map.md');
  const expectedHeaders = [
    'Daily Music destination',
    'Mineradio source',
    'Original function/class',
    'What changed',
    'Why',
    'Dependencies',
    'License attribution',
    'Tests',
    'Status',
  ];
  for (const header of expectedHeaders) assert.match(source, new RegExp(`\\|[^\\n]*${header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*\\|`));

  for (const concept of [
    'source-qualified identity',
    'concurrent search failure isolation',
    'lazy playlist paging',
    'explicit entitlement state',
    'capability-driven account actions',
  ]) assert.match(source, new RegExp(concept, 'i'));

  for (const status of ['PLANNED', 'SECURITY_EXCLUDED', 'BLOCKED_BY_PROVIDER', 'ALREADY_IMPLEMENTED_DAILY_MUSIC']) {
    assert.match(source, new RegExp(`\\b${status}\\b`));
  }
});

test('migration map records immutable source and target checkpoints', () => {
  const source = read('docs/mineradio-migration-map.md');
  assert.match(source, /e0dd4180ea4df2b9c73b437ce7da94c05989ae3/);
  assert.match(source, /ea4d8ec7f878899d21d7123839284379fb62155c/);
  assert.match(source, /4e17cd8b76806311921c2d21477cb14c220c2eae/);
  assert.match(source, /read-only/i);
  assert.match(source, /GPL-3\.0-only/);
});
