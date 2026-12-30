'use strict';

(function createMineRadioLanguageControl(global) {
  var api = global.MineRadioI18n;
  if (!api) return;

  function reflectLocale(control, locale) {
    Array.prototype.forEach.call(control.querySelectorAll('[data-mineradio-locale]'), function (button) {
      button.setAttribute('aria-pressed', button.dataset.mineradioLocale === locale ? 'true' : 'false');
    });
  }

  function mountLanguageControl() {
    var existing = global.document.querySelector('[data-mineradio-language-control]');
    if (existing) return existing;
    var host = global.document.getElementById('top-right');
    if (!host) return null;
    var control = global.document.createElement('div');
    control.className = 'mineradio-language-control';
    control.setAttribute('data-mineradio-language-control', '');
    control.setAttribute('role', 'group');
    control.setAttribute('aria-label', api.t('language.selector'));
    control.innerHTML = '<button type="button" data-mineradio-locale="en-US" data-i18n-aria-label="language.english" aria-pressed="false">EN</button>' +
      '<button type="button" data-mineradio-locale="zh-CN" data-i18n-aria-label="language.chinese" aria-pressed="false">中文</button>';
    Array.prototype.forEach.call(control.querySelectorAll('[data-mineradio-locale]'), function (button) {
      button.addEventListener('click', function () {
        global.MineRadioI18n.setLocale(button.dataset.mineradioLocale);
      });
    });
    host.insertBefore(control, host.firstChild);
    api.translateDocument(control);
    reflectLocale(control, api.getLocale());
    api.subscribe(function (locale) {
      control.setAttribute('aria-label', api.t('language.selector'));
      reflectLocale(control, locale);
    });
    return control;
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', mountLanguageControl, { once: true });
  } else {
    mountLanguageControl();
  }
})(window);
