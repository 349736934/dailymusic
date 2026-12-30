'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');
const contractPath = path.join(appRoot, 'chrome-extension-src', 'visual-control-contract.json');

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

function extractArray(source, name) {
  const start = source.indexOf(`var ${name} = [`);
  assert.notEqual(start, -1, `missing ${name}`);
  const opening = source.indexOf('[', start);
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
    if (character === '[') depth += 1;
    if (character === ']' && --depth === 0) return vm.runInNewContext(`(${source.slice(opening, index + 1)})`);
  }
  throw new Error(`unterminated ${name}`);
}

test('Chrome exposes every audited browser visual control and hides only explicit native groups', () => {
  assert.equal(fs.existsSync(contractPath), true, 'missing Chrome visual-control contract');
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  const html = read('public/index.html');
  const markerSource = html + '\n' + read('public/js/modules/07-fx/06-hotkeys.js');
  const css = read('chrome-extension-src/extension-local.css');
  const expectedGroups = {
    core: ['fx-intensity', 'fx-depth', 'fx-point', 'fx-speed', 'fx-twist', 'fx-color', 'fx-scatter', 'fx-bloom'],
    lyrics: ['fx-lyricscale', 'fx-lyricx', 'fx-lyricy', 'fx-lyricz', 'fx-lyrictiltx', 'fx-lyrictilty', 'fx-lyricspacing', 'fx-lyriclineheight', 'fx-lyricweight'],
    soundTerrain: ['fx-sonicamp', 'fx-sonicspeed', 'fx-sonicdensity', 'fx-sonicrange', 'fx-sonicdepth'],
    pulseGrid: ['fx-sonicwegain', 'fx-sonicweaudio', 'fx-sonicwerange', 'fx-sonicwepeak'],
    shelfCamera: ['fx-shelfsize', 'fx-shelfx', 'fx-shelfy', 'fx-shelfz', 'fx-shelfangle', 'fx-shelfcamenter', 'fx-shelfcamexit'],
  };
  assert.deepEqual(contract.browserCompatibleControls, expectedGroups);
  for (const ids of Object.values(expectedGroups)) {
    for (const id of ids) assert.match(html, new RegExp(`id=["']${id}["']`), `missing browser control ${id}`);
  }
  assert.deepEqual(contract.desktopOnlyControls, [
    'update-entry',
    'wallpaper-engine-row',
    'wallpaper-engine-modal',
    't-desktopLyrics',
    't-desktopLyricsClickThrough',
    't-desktopLyricsCinema',
    't-desktopLyricsHighlight',
    't-wallpaperMode',
    'desktop-lyrics-controls',
    'global-hotkey-controls',
    'desktop-lyrics-fps-seg',
    'close-behavior-seg',
    'memory-controls',
    'cache-storage-panel',
  ]);
  for (const marker of contract.desktopOnlyControls) {
    assert.match(markerSource, new RegExp(`data-desktop-only-control=["']${marker}["']`), `missing native marker ${marker}`);
  }
  assert.match(css, /html\[data-mineradio-edition="local"\]\s+\[data-desktop-only-control\]/);
});

test('the audited persistence contract includes every browser visual subsystem', () => {
  assert.equal(fs.existsSync(contractPath), true, 'missing Chrome visual-control contract');
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  const source = read('public/js/modules/07-fx/00-preset-archive-data.js');
  const archiveKeys = extractArray(source, 'USER_FX_SHARE_KEYS');
  assert.equal(new Set(archiveKeys).size, archiveKeys.length, 'archive persistence keys must be unique');
  for (const key of contract.requiredCustomizationKeys) {
    assert.equal(archiveKeys.includes(key), true, `visual customization key is not persisted: ${key}`);
  }
  for (const required of [
    'intensity', 'depth', 'visualTintColor', 'backgroundColor', 'backgroundOpacity',
    'lyricScale', 'lyricOffsetX', 'lyricOffsetY', 'lyricOffsetZ', 'lyricGlowStrength',
    'sonicGroundAmplitude', 'sonicWorkshopAudioIntensity', 'shelfSize',
    'shelfCameraEnterSpeed', 'cameraViewMode', 'performanceQuality',
  ]) assert.equal(contract.requiredCustomizationKeys.includes(required), true, `contract omitted ${required}`);
});
