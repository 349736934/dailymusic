var REQUIRED_VISUAL_PRESET_IDS = [
  'emily',
  'tunnel',
  'planet',
  'void',
  'vinyl',
  'galaxy',
  'requiem',
  'sound-terrain',
  'pulse-grid'
];
var visualPresetAssetState = {
  checked: false,
  ok: null,
  bytes: 0,
  error: ''
};

function reportVisualQaFailure(message, detail) {
  var suffix = detail == null || detail === '' ? '' : ' · ' + String(detail);
  console.error('[MineRadio Visual QA] ' + message + suffix);
  return false;
}

function visualPresetRegistrySnapshot() {
  var indices = presetMeta.map(function (_, index) { return index; });
  var ids = presetMeta.map(function (preset) { return String(preset && preset.id || ''); });
  var uniqueIds = {};
  ids.forEach(function (id) { if (id) uniqueIds[id] = true; });
  var ok = presetMeta.length === REQUIRED_VISUAL_PRESET_IDS.length &&
    indices.every(function (index) { return index >= 0 && index <= 8; }) &&
    ids.every(function (id, index) { return id === REQUIRED_VISUAL_PRESET_IDS[index]; }) &&
    Object.keys(uniqueIds).length === REQUIRED_VISUAL_PRESET_IDS.length;
  return { ok: ok, count: presetMeta.length, indices: indices, ids: ids };
}

function visualPresetGridSnapshot() {
  var cards = Array.prototype.slice.call(document.querySelectorAll('#preset-grid .preset-card'));
  var entries = cards.map(function (card) {
    return {
      index: Number(card.dataset.preset),
      id: String(card.dataset.presetId || '')
    };
  });
  var seen = {};
  var ok = entries.length === REQUIRED_VISUAL_PRESET_IDS.length && entries.every(function (entry) {
    var valid = Number.isInteger(entry.index) && entry.index >= 0 && entry.index < presetMeta.length &&
      entry.id === String(presetMeta[entry.index] && presetMeta[entry.index].id || '') && !seen[entry.index];
    seen[entry.index] = true;
    return valid;
  });
  return { ok: ok, count: entries.length, entries: entries };
}

function visualPresetModules() {
  return [
    { index: 7, name: 'Sound Terrain', api: window.DailyMusicSoundTerrain },
    { index: 8, name: 'Pulse Grid', api: window.DailyMusicPulseGrid }
  ];
}

function visualPresetModuleReady(entry) {
  return !!(
    entry && entry.api && Number(entry.api.INDEX) === entry.index &&
    typeof entry.api.onPresetChange === 'function' && typeof entry.api.clear === 'function'
  );
}

function visualPresetModuleSnapshot() {
  var modules = visualPresetModules();
  return {
    soundTerrain: visualPresetModuleReady(modules[0]),
    pulseGrid: visualPresetModuleReady(modules[1])
  };
}

function applyVisualPresetModuleChange(previousPreset, nextPreset) {
  var modules = visualPresetModules();
  var applied = [];
  var current = null;
  var context = { scene: scene, fx: fx };
  try {
    modules.forEach(function (entry) {
      current = entry;
      var involved = entry.index === previousPreset || entry.index === nextPreset;
      if (!visualPresetModuleReady(entry)) {
        if (involved) throw new Error('module interface is incomplete');
        return;
      }
      entry.api.onPresetChange(previousPreset, nextPreset, context);
      applied.push(entry);
    });
    return { ok: true };
  } catch (error) {
    fx.preset = previousPreset;
    if (current && current.index === nextPreset && current.api && typeof current.api.clear === 'function') {
      try { current.api.clear(); } catch (cleanupError) { }
    } else if (current && current.api && typeof current.api.onPresetChange === 'function') {
      try { current.api.onPresetChange(nextPreset, previousPreset, { scene: scene, fx: fx }); } catch (currentRollbackError) { }
    }
    for (var i = applied.length - 1; i >= 0; i--) {
      try {
        applied[i].api.onPresetChange(nextPreset, previousPreset, { scene: scene, fx: fx });
      } catch (rollbackError) {
        if (applied[i].index === nextPreset && typeof applied[i].api.clear === 'function') {
          try { applied[i].api.clear(); } catch (cleanupError) { }
        }
      }
    }
    return {
      ok: false,
      name: current ? current.name : 'Specialized visual preset',
      error: String(error && error.message || error || 'unknown initialization error')
    };
  }
}

function getVisualPresetQaReport() {
  var registry = visualPresetRegistrySnapshot();
  var grid = visualPresetGridSnapshot();
  var modules = visualPresetModuleSnapshot();
  var assets = {
    skullPoints: {
      checked: visualPresetAssetState.checked,
      ok: visualPresetAssetState.ok,
      bytes: visualPresetAssetState.bytes,
      error: visualPresetAssetState.error
    }
  };
  var errors = [];
  if (!registry.ok) errors.push('The preset registry must contain numeric indices 0–8 and the nine stable semantic IDs.');
  if (!grid.ok) errors.push('The rendered preset grid must contain one matching card for every preset.');
  if (!modules.soundTerrain) errors.push('Sound Terrain did not register at preset 7.');
  if (!modules.pulseGrid) errors.push('Pulse Grid did not register at preset 8.');
  if (assets.skullPoints.checked && !assets.skullPoints.ok) errors.push('The Requiem skull point-cloud asset could not be loaded.');
  return {
    ok: errors.length === 0,
    active: {
      index: Number(fx && fx.preset),
      id: String(presetMeta[Number(fx && fx.preset)] && presetMeta[Number(fx && fx.preset)].id || '')
    },
    registry: registry,
    grid: grid,
    modules: modules,
    assets: assets,
    errors: errors
  };
}

async function checkVisualPresetAssets() {
  visualPresetAssetState.checked = true;
  visualPresetAssetState.ok = false;
  visualPresetAssetState.bytes = 0;
  visualPresetAssetState.error = '';
  try {
    var response = await fetch('assets/requiem-skull-points.bin', { cache: 'no-store' });
    if (!response || !response.ok) throw new Error('HTTP ' + String(response && response.status || 0));
    var payload = await response.arrayBuffer();
    visualPresetAssetState.bytes = payload.byteLength;
    if (payload.byteLength < 1024) throw new Error('asset is unexpectedly small');
    visualPresetAssetState.ok = true;
  } catch (error) {
    visualPresetAssetState.error = String(error && error.message || error || 'unknown asset error');
  }
  return visualPresetAssetState.ok;
}

async function validateVisualPresetRuntime(options) {
  options = options || {};
  if (options.checkAssets !== false) await checkVisualPresetAssets();
  var report = getVisualPresetQaReport();
  report.errors.forEach(function (message) { reportVisualQaFailure(message); });
  return report;
}

function resolveVisualPresetIndex(value) {
  if (typeof value === 'string') {
    var normalized = value.trim();
    // Names used up to 1.6.1, still found in shared visuals.
    normalized = { 'sonic-topography': 'sound-terrain', 'sonic-workshop': 'pulse-grid' }[normalized] || normalized;
    var semanticIndex = presetMeta.findIndex(function (preset) { return preset && preset.id === normalized; });
    if (semanticIndex >= 0) return semanticIndex;
    if (!/^\d+$/.test(normalized)) return -1;
    value = Number(normalized);
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= presetMeta.length) return -1;
  return value;
}

function bindPresetGridInteractions(grid) {
  if (!grid || grid._presetDelegationBound) return;
  grid._presetDelegationBound = true;
  function cardFromEvent(event) {
    var card = event && event.target && event.target.closest ? event.target.closest('.preset-card') : null;
    return card && grid.contains && !grid.contains(card) ? null : card;
  }
  grid.addEventListener('click', function (event) {
    var card = cardFromEvent(event);
    if (!card) return;
    setPreset(card.dataset.presetId || card.dataset.preset);
  });
  grid.addEventListener('keydown', function (event) {
    if (!event || (event.key !== 'Enter' && event.key !== ' ')) return;
    var card = cardFromEvent(event);
    if (!card) return;
    event.preventDefault();
    setPreset(card.dataset.presetId || card.dataset.preset);
  });
}

function presetUiName(meta) {
  if (typeof mineRadioT !== 'function') return meta.name;
  return mineRadioT('visuals.presets.' + meta.id + '.name', meta.name);
}
function presetUiDescription(meta) {
  if (typeof mineRadioT !== 'function') return meta.desc;
  return mineRadioT('visuals.presets.' + meta.id + '.description', meta.desc);
}
function presetUiEscape(value) {
  if (typeof escHtml === 'function') return escHtml(value);
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function buildPresetGrid() {
  var grid = document.getElementById('preset-grid');
  if (!grid) return;
  var seen = {};
  var order = presetDisplayOrder.filter(function (id) {
    var ok = id >= 0 && id < presetMeta.length && !seen[id];
    seen[id] = true;
    return ok;
  });
  presetMeta.forEach(function (_, id) {
    if (!seen[id]) order.push(id);
  });
  grid.innerHTML = order.map(function (i) {
    var p = presetMeta[i];
    var name = presetUiEscape(presetUiName(p));
    var desc = presetUiEscape(presetUiDescription(p));
    return '<div class="preset-card" role="button" tabindex="0" aria-pressed="false" data-preset="' + i + '" data-preset-id="' + presetUiEscape(p.id) + '">' +
      '<div class="pc-icon">' + presetIcons[i] + '</div>' +
      '<div class="pc-name">' + name + '</div>' +
      '<div class="pc-desc">' + desc + '</div>' +
      '</div>';
  }).join('');
  bindPresetGridInteractions(grid);
  refreshPresetGrid();
  validateVisualPresetRuntime({ checkAssets: false });
}
function refreshPresetGrid() {
  document.querySelectorAll('#preset-grid .preset-card').forEach(function (el) {
    var active = Number(el.dataset.preset) === fx.preset;
    el.classList.toggle('active', active);
    el.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}
function triggerPresetParticleTransition(fromPreset, toPreset) {
  presetTransition.active = true;
  presetTransition.start = uniforms.uTime.value;
  presetTransition.duration = toPreset === 5 ? 0.30 : 0.24;
  presetTransition.from = fromPreset;
  presetTransition.to = toPreset;
  var newVisual = toPreset >= 4;
  var wallpaperFlow = toPreset === 5;
  uniforms.uScatter.value = Math.max(uniforms.uScatter.value, fx.scatter + (newVisual ? (wallpaperFlow ? 0.008 : 0.024) : 0.12));
  uniforms.uBurstAmt.value = Math.max(uniforms.uBurstAmt.value, wallpaperFlow ? 0.05 : 0.15);
  camPunch = Math.max(camPunch, wallpaperFlow ? 0.04 : 0.12);
  for (var i = 0; i < 3; i++) {
    triggerRipple((Math.random() - 0.5) * 3.4, (Math.random() - 0.5) * 3.4, 0.58 + Math.random() * 0.32);
  }
  var card = document.querySelector('.preset-card[data-preset="' + toPreset + '"]');
  if (card) {
    card.classList.remove('switching');
    void card.offsetWidth;
    card.classList.add('switching');
    setTimeout(function () { card.classList.remove('switching'); }, 760);
  }
}
function tickPresetTransition() {
  if (!presetTransition.active) return;
  var raw = (uniforms.uTime.value - presetTransition.start) / presetTransition.duration;
  var t = Math.max(0, Math.min(1, raw));
  var wave = Math.sin(t * Math.PI);
  var newVisual = presetTransition.to >= 4;
  var wallpaperFlow = presetTransition.to === 5;
  uniforms.uScatter.value = Math.max(uniforms.uScatter.value, fx.scatter + wave * (newVisual ? (wallpaperFlow ? 0.008 : 0.026) : 0.16));
  uniforms.uBurstAmt.value = Math.max(uniforms.uBurstAmt.value, wave * (wallpaperFlow ? 0.045 : (newVisual ? 0.12 : 0.15)));
  uniforms.uPointScale.value = fx.point * (1 + wave * (wallpaperFlow ? 0.016 : 0.048));
  if (raw >= 1) {
    presetTransition.active = false;
    syncFxUniforms();
  }
}
function setPreset(p, opts) {
  opts = opts || {};
  p = resolveVisualPresetIndex(p);
  if (p < 0) return reportVisualQaFailure('Rejected an unknown visual preset.', String(arguments[0]));
  if (p === 7 && !visualPresetModuleSnapshot().soundTerrain) {
    return reportVisualQaFailure('Sound Terrain is unavailable; preset 7 was not activated.');
  }
  if (p === 8 && !visualPresetModuleSnapshot().pulseGrid) {
    return reportVisualQaFailure('Pulse Grid is unavailable; preset 8 was not activated.');
  }
  var prev = fx.preset;
  var changed = prev !== p;
  fx.preset = p;
  if (changed) {
    var moduleChange = applyVisualPresetModuleChange(prev, p);
    if (!moduleChange.ok) {
      return reportVisualQaFailure(moduleChange.name + ' failed to initialize; preset was not activated.', moduleChange.error);
    }
  }
  if (changed && prev === SKULL_PRESET_INDEX && p !== SKULL_PRESET_INDEX) clearSkullPresetResidue();
  if (p === SKULL_PRESET_INDEX) loadSkullParticleAsset();
  uniforms.uPreset.value = p;
  refreshPresetGrid();
  if (typeof updateSonicSeriesControlVisibility === 'function') updateSonicSeriesControlVisibility();
  if (typeof updateSonicWorkshopColorControls === 'function') updateSonicWorkshopColorControls();
  if (changed && !opts.skipTransition) triggerPresetParticleTransition(prev, p);
  // 每个预设对应的相机基线 (改 userOrbit)
  if (changed && !opts.preserveCamera) {
    if (p === 5) {
      captureCurrentOrbitAsBaseline();
      requestStageLyricCameraSnap(12);
    } else if (typeof applyPresetOrbitBaseline === 'function') {
      applyPresetOrbitBaseline(p);
    }
  }
  if (changed && !opts.silent) {
    var presetToastName = presetUiName(presetMeta[p]);
    showToast(typeof mineRadioT === 'function'
      ? mineRadioT('visuals.presetChanged', '视觉预设：{name}', { name: presetToastName })
      : '视觉预设：' + presetToastName);
  }
  var shouldCommitPlaybackPreset = !!opts.commitPlaybackPreset || !opts.noSave;
  if (shouldCommitPlaybackPreset) {
    playbackVisualPreset = p;
    startupVisualPreviewActive = false;
  }
  if (!opts.noSave) {
    saveLyricLayout({ user: !opts.silent, reason: 'preset' });
  }
  return true;
}

window.MineRadioVisualQA = Object.freeze({
  getReport: getVisualPresetQaReport,
  validate: validateVisualPresetRuntime
});

if (typeof registerMineRadioLocaleRenderer === 'function') {
  registerMineRadioLocaleRenderer('visual-console', function () {
    buildPresetGrid();
    renderUserFxArchives();
  });
}

function syncFxUniforms() {
  uniforms.uPreset.value = fx.preset;
  uniforms.uIntensity.value = fx.intensity;
  uniforms.uDepth.value = fx.depth;
  uniforms.uPointScale.value = fx.point;
  uniforms.uSpeed.value = fx.speed;
  uniforms.uTwist.value = fx.twist;
  uniforms.uColorBoost.value = fx.color;
  uniforms.uScatter.value = fx.scatter;
  uniforms.uCoverRes.value = normalizeCoverResolution(fx.coverResolution);
  uniforms.uBgFade.value = fx.bgFade;
  uniforms.uBloomStrength.value = fx.bloom ? fx.bloomStrength : 0;
  if (bloomParticles) bloomParticles.visible = fx.bloom && fx.bloomStrength > 0.01;
  uniforms.uEdgeEnabled.value = fx.edge ? 1 : 0;
  if (uniforms.uTintColor) uniforms.uTintColor.value.set(normalizeHexColor(fx.visualTintColor || '#9db8cf'));
  if (uniforms.uTintStrength) uniforms.uTintStrength.value = fx.visualTintMode === 'custom' ? 0.42 : 0;
  syncSkullParticleColors();
}
