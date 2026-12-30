// Desktop loads this bridge without the Chrome i18n runtime. Every call keeps
// its original Chinese string as the exact desktop-safe fallback.
var mineRadioLocaleRenderers = new Map();

function interpolateMineRadioFallback(template, params) {
  var values = params && typeof params === 'object' ? params : {};
  return String(template == null ? '' : template).replace(/\{\{([^{}]+)\}\}|\{([^{}]+)\}/g, function (match, doubleKey, singleKey) {
    var key = String(doubleKey || singleKey || '').trim();
    return Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match;
  });
}

function mineRadioSourceLabel(providerId, fallback) {
  return mineRadioT('providers.tags.' + providerId, fallback);
}
function mineRadioShortSourceLabel(providerId) {
  var short = { local: 'LOCAL', qq: 'QQ', kugou: 'KG', qishui: 'QS', spotify: 'SP' }[providerId] || 'NE';
  return mineRadioT('providers.shortTags.' + (short === 'NE' ? 'netease' : providerId), short);
}
function mineRadioT(key, chineseFallback, params) {
  var api = window.MineRadioI18n;
  if (api && typeof api.t === 'function') {
    var translated = api.t(key, params);
    if (translated !== key) return translated;
  }
  return interpolateMineRadioFallback(chineseFallback == null ? key : chineseFallback, params);
}

function registerMineRadioLocaleRenderer(id, renderer) {
  id = String(id || '');
  if (!id || typeof renderer !== 'function') return function () {};
  mineRadioLocaleRenderers.set(id, renderer);
  return function unregisterMineRadioLocaleRenderer() {
    if (mineRadioLocaleRenderers.get(id) === renderer) mineRadioLocaleRenderers.delete(id);
  };
}

function refreshMineRadioLocaleRenderers() {
  mineRadioLocaleRenderers.forEach(function (renderer) {
    try { renderer(); } catch (error) { }
  });
}

window.mineRadioT = mineRadioT;
window.registerMineRadioLocaleRenderer = registerMineRadioLocaleRenderer;
window.refreshMineRadioLocaleRenderers = refreshMineRadioLocaleRenderers;
if (window.MineRadioI18n && typeof window.MineRadioI18n.subscribe === 'function') {
  window.MineRadioI18n.subscribe(refreshMineRadioLocaleRenderers);
}
