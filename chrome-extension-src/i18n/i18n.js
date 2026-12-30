'use strict';

(function createMineRadioI18n(global) {
  var STORAGE_KEY = 'mineradio-language-v1';
  var SUPPORTED_LOCALES = Object.freeze(['en-US', 'zh-CN']);
  var dictionaries = global.MineRadioMessages || {};
  var missingKeys = new Set();
  var listeners = new Set();

  function resolveBrowserLocale(languages) {
    var list = Array.isArray(languages) ? languages : [languages];
    var primary = String(list[0] || '');
    return /^zh(?:-|$)/i.test(primary) ? 'zh-CN' : 'en-US';
  }

  function storedLocale() {
    try {
      var value = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      return SUPPORTED_LOCALES.indexOf(value) >= 0 ? value : '';
    } catch (error) {
      return '';
    }
  }

  var locale = storedLocale() || 'en-US';

  function interpolate(template, params) {
    var values = params && typeof params === 'object' ? params : {};
    return String(template).replace(/\{\{([^{}]+)\}\}|\{([^{}]+)\}/g, function (_match, doubleKey, singleKey) {
      var key = String(doubleKey || singleKey || '').trim();
      return Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : _match;
    });
  }

  function t(key, params) {
    key = String(key || '');
    var active = dictionaries[locale] || {};
    var fallback = dictionaries['en-US'] || {};
    var message = active[key];
    if (message == null) message = fallback[key];
    if (message == null) {
      missingKeys.add(key);
      return key;
    }
    return interpolate(message, params);
  }

  function translatableNodes(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    var selector = '[data-i18n],[data-i18n-placeholder],[data-i18n-title],[data-i18n-aria-label]';
    var nodes = Array.prototype.slice.call(root.querySelectorAll(selector));
    if (typeof root.matches === 'function' && root.matches(selector)) nodes.unshift(root);
    return nodes;
  }

  function translationParams(node) {
    var reserved = { placeholder: true, title: true, 'aria-label': true };
    var names = typeof node.getAttributeNames === 'function'
      ? node.getAttributeNames()
      : Object.keys(node.attributes || {});
    return names.reduce(function (params, name) {
      if (name.indexOf('data-i18n-') !== 0) return params;
      var parameter = name.slice('data-i18n-'.length);
      if (!parameter || reserved[parameter]) return params;
      params[parameter] = node.getAttribute(name);
      return params;
    }, {});
  }

  function translateDocument(root) {
    var nodes = translatableNodes(root || global.document);
    nodes.forEach(function (node) {
      var params = translationParams(node);
      if (node.hasAttribute('data-i18n')) node.textContent = t(node.getAttribute('data-i18n'), params);
      if (node.hasAttribute('data-i18n-placeholder')) node.placeholder = t(node.getAttribute('data-i18n-placeholder'), params);
      if (node.hasAttribute('data-i18n-title')) node.title = t(node.getAttribute('data-i18n-title'), params);
      if (node.hasAttribute('data-i18n-aria-label')) node.setAttribute('aria-label', t(node.getAttribute('data-i18n-aria-label'), params));
    });
    if (global.document && global.document.documentElement) {
      global.document.documentElement.lang = locale;
    }
    return nodes.length;
  }

  function setLocale(nextLocale) {
    nextLocale = SUPPORTED_LOCALES.indexOf(nextLocale) >= 0
      ? nextLocale
      : resolveBrowserLocale([nextLocale]);
    locale = nextLocale;
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, locale);
    } catch (error) { }
    translateDocument(global.document);
    Array.from(listeners).forEach(function (listener) {
      try { listener(locale); } catch (error) { }
    });
    return locale;
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.add(listener);
    return function unsubscribeMineRadioLocale() { listeners.delete(listener); };
  }

  global.MineRadioI18n = Object.freeze({
    t: t,
    getLocale: function () { return locale; },
    setLocale: setLocale,
    subscribe: subscribe,
    translateDocument: translateDocument,
    resolveBrowserLocale: resolveBrowserLocale,
    getMissingKeys: function () { return Array.from(missingKeys).sort(); },
    getSupportedLocales: function () { return SUPPORTED_LOCALES.slice(); }
  });

  if (global.document) {
    if (global.document.readyState === 'loading' && typeof global.document.addEventListener === 'function') {
      global.document.addEventListener('DOMContentLoaded', function () { translateDocument(global.document); }, { once: true });
    } else {
      translateDocument(global.document);
    }
  }
})(window);
