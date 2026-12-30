'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const presetSource = fs.readFileSync(path.join(root, 'public/js/modules/07-fx/00-preset-archive-data.js'), 'utf8');
const gridSource = fs.readFileSync(path.join(root, 'public/js/modules/07-fx/04-preset-grid-uniforms.js'), 'utf8');
const homeSource = fs.readFileSync(path.join(root, 'public/js/modules/05-playback/03a-home-dashboard.js'), 'utf8');
const hotkeySource = fs.readFileSync(path.join(root, 'public/js/modules/07-fx/06-hotkeys.js'), 'utf8');
const workspaceSource = fs.readFileSync(path.join(root, 'public/js/modules/07-fx/09-console-workspace.js'), 'utf8');

function dictionary(locale) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, `chrome-extension-src/i18n/${locale}.js`), 'utf8'), context);
  return context.window.MineRadioMessages[locale];
}

const presets = [
  ['emily', 'Emily Cover'], ['tunnel', 'Tunnel'], ['planet', 'Planet'], ['void', 'Void'],
  ['vinyl', 'Vinyl'], ['galaxy', 'Galaxy'], ['requiem', 'Requiem'],
  ['sound-terrain', 'Sound Terrain'], ['pulse-grid', 'Pulse Grid'],
];

test('all nine stable presets have bilingual names/descriptions without changing numeric mappings', () => {
  const english = dictionary('en-US');
  const chinese = dictionary('zh-CN');
  presets.forEach(([id, englishName], index) => {
    assert.equal(english[`visuals.presets.${id}.name`], englishName);
    assert.ok(english[`visuals.presets.${id}.description`]);
    assert.ok(chinese[`visuals.presets.${id}.name`]);
    assert.ok(chinese[`visuals.presets.${id}.description`]);
    assert.match(presetSource, new RegExp(`id: '${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
  });
  assert.match(gridSource, /data-preset="' \+ i \+ '"/);
  assert.match(gridSource, /data-preset-id="' \+ presetUiEscape\(p\.id\) \+ '"/);
});

test('preset grid and User FX Archive translate at their real render functions', () => {
  assert.match(gridSource, /function presetUiName\(/);
  assert.match(gridSource, /visuals\.presets\.' \+ meta\.id \+ '\.name/);
  assert.match(gridSource, /function presetUiDescription\(/);
  assert.match(presetSource, /mineRadioT\('userFx\.apply'/);
  assert.match(presetSource, /mineRadioT\('userFx\.save'/);
  assert.match(presetSource, /mineRadioT\('toasts\.archiveSaved'/);
  assert.match(presetSource, /\{ name: slot\.name \}/);
  assert.doesNotMatch(presetSource, /mineRadioT\(\s*(?:slot\.name|custom.*name)/i);
});

test('visual locale renderer is narrow and never changes a preset or playback', () => {
  assert.match(gridSource, /registerMineRadioLocaleRenderer\('visual-console'/);
  const registration = gridSource.slice(gridSource.indexOf("registerMineRadioLocaleRenderer('visual-console'"));
  assert.match(registration, /buildPresetGrid\(\)/);
  assert.match(registration, /renderUserFxArchives\(\)/);
  assert.doesNotMatch(registration.slice(0, 500), /setPreset\(|playQueueAt\(|loadSong\(|createAudioGraph\(/);
});

test('headed-QA English surfaces keep required Home, Visual Console and hotkey translations', () => {
  const english = dictionary('en-US');
  const chinese = dictionary('zh-CN');
  const requiredKeys = [
    'home.importMusic',
    'home.reviewNext',
    'home.waitingRecord',
    'visuals.workspace.searchPlaceholder',
    'visuals.workspace.tabs.home',
    'visuals.workspace.groups.home.presets.title',
    'visuals.workspace.groups.home.archives.title',
    'hotkeys.button',
    'hotkeys.title',
    'hotkeys.localHelp',
  ];
  for (const key of requiredKeys) {
    assert.ok(english[key], `missing en-US ${key}`);
    assert.ok(chinese[key], `missing zh-CN ${key}`);
  }

  assert.match(homeSource, /registerMineRadioLocaleRenderer\('home-dashboard'/);
  assert.match(workspaceSource, /registerMineRadioLocaleRenderer\('visual-console-workspace'/);
  assert.match(hotkeySource, /registerMineRadioLocaleRenderer\('hotkey-settings'/);
  assert.match(workspaceSource, /visuals\.workspace\.groups\.' \+ tabMeta\.key \+ '\.' \+ groupMeta\.key/);
  assert.match(hotkeySource, /hotkeys\.categories\.' \+ categoryKey/);

  for (const source of [homeSource, workspaceSource, hotkeySource]) {
    const registration = source.slice(source.lastIndexOf('registerMineRadioLocaleRenderer'));
    assert.doesNotMatch(registration, /location\.reload|playQueueAt\(|loadSong\(|createAudioGraph\(|setPreset\(/);
  }
});
