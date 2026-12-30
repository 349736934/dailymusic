'use strict';

// Daily Music (Mac and iPhone): go full screen by itself after a few quiet seconds.
// While music plays and nothing is being used (no touches, no open panel, menu, search or
// shelf), the player switches to full screen after the chosen time. A tap brings the
// controls back. Visual settings → 系统 → 全屏显示: Never, 3, 5 (default) or 10 seconds.
(function (global) {
  var document = global.document;
  if (!document) return;
  var KEY = 'dm-auto-fullscreen-seconds';
  var CHOICES = [0, 3, 5, 10];
  var seconds = 5;
  try {
    var saved = global.localStorage.getItem(KEY);
    if (saved !== null && CHOICES.indexOf(Number(saved)) >= 0) seconds = Number(saved);
  } catch (_) {}
  var lastActivity = Date.now();

  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }
  function t(en, cn) { return zh() ? cn : en; }
  function $(id) { return document.getElementById(id); }
  function shown(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.classList.contains('show') || el.classList.contains('peek') || el.classList.contains('open')) return true;
    return false;
  }

  function busy() {
    if (document.documentElement.classList.contains('dm-drive')) return true;
    if (document.body && document.body.classList.contains('splash-active')) return true;
    if (shown($('fx-panel')) || shown($('playlist-panel')) || shown($('mini-queue-popover'))) return true;
    var account = $('mineradio-account-modal');
    if (account && !account.hidden && global.getComputedStyle(account).display !== 'none') return true;
    if (document.querySelector('.am-modal:not([hidden]), .modal-mask.show, .dm-sp-panel.show, #sp-modal.show')) return true;
    if (global.shelfPinnedOpen || (global.shelfManager && global.shelfManager.hasOpenContent && global.shelfManager.hasOpenContent())) return true;
    var active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return true;
    var search = $('search-input') || document.querySelector('#search-area input');
    if (search && String(search.value || '').trim()) return true;
    if (document.documentElement.classList.contains('dm-panel-open')) return true;
    return false;
  }
  function playing() {
    try { return typeof global.hasActivePlaybackControls === 'function' ? !!global.hasActivePlaybackControls() : !!global.playing; } catch (_) { return false; }
  }

  function poke() { lastActivity = Date.now(); }
  ['touchstart', 'touchmove', 'pointerdown', 'mousemove', 'wheel', 'keydown', 'scroll', 'input'].forEach(function (type) {
    document.addEventListener(type, poke, { passive: true, capture: true });
  });

  global.setInterval(function () {
    if (!seconds || global.immersiveMode || typeof global.setImmersiveMode !== 'function') return;
    if (Date.now() - lastActivity < seconds * 1000) return;
    if (!playing() || busy()) { poke(); return; }
    try { global.setImmersiveMode(true); } catch (_) {}
  }, 500);

  // ---------- Visual settings → 系统 → 全屏显示 ----------
  function label(value) {
    if (!value) return t('Never', '从不');
    return t(value + ' s', value + ' 秒');
  }
  function paint(seg) {
    Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) {
      var on = Number(b.getAttribute('data-dm-fullscreen')) === seconds;
      b.classList.toggle('active', on);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.textContent = label(Number(b.getAttribute('data-dm-fullscreen')));
    });
  }
  function mount() {
    var page = $('fx-console-page-system');
    if (!page) return false;
    if ($('dm-fullscreen-group')) return true;
    var fold = document.createElement('section');
    fold.id = 'dm-fullscreen-group';
    fold.className = 'fx-fold fx-console-group open';
    fold.setAttribute('data-fx-console-tab', 'system');
    var head = document.createElement('button');
    head.type = 'button';
    head.className = 'fx-fold-head fx-console-group-head';
    head.setAttribute('aria-expanded', 'true');
    head.innerHTML = '<span class="fx-fold-title"><strong></strong><small></small></span><span class="arrow">▶</span>';
    var body = document.createElement('div');
    body.className = 'fx-fold-body fx-console-group-body';
    var row = document.createElement('div');
    row.className = 'fx-row dm-fullscreen-row';
    var name = document.createElement('div');
    name.className = 'dm-fullscreen-label';
    var seg = document.createElement('div');
    seg.className = 'fx-seg dm-fullscreen-seg';
    seg.setAttribute('role', 'group');
    CHOICES.forEach(function (value) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-dm-fullscreen', String(value));
      b.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        seconds = value;
        try { global.localStorage.setItem(KEY, String(value)); } catch (_) {}
        poke();
        paint(seg);
      });
      seg.appendChild(b);
    });
    row.appendChild(name);
    row.appendChild(seg);
    body.appendChild(row);
    head.addEventListener('click', function () {
      var open = !fold.classList.contains('open');
      fold.classList.toggle('open', open);
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    fold.appendChild(head);
    fold.appendChild(body);
    page.insertBefore(fold, page.firstChild);
    function words() {
      head.querySelector('strong').textContent = t('Full screen', '全屏显示');
      head.querySelector('small').textContent = t('Go full screen by itself when nothing is being used', '一段时间无操作后自动进入全屏');
      name.textContent = t('Auto full screen after', '自动全屏时间');
      paint(seg);
    }
    words();
    if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') global.MineRadioI18n.subscribe(words);
    return true;
  }
  var tries = 0;
  (function wait() {
    if (mount() || ++tries > 120) return;
    global.setTimeout(wait, 500);
  })();
  // The settings panel may rebuild itself; put the section back if it goes missing.
  global.setInterval(function () { if ($('fx-console-page-system') && !$('dm-fullscreen-group')) mount(); }, 2000);

  global.DailyMusicAutoFullscreen = {
    get: function () { return seconds; },
    set: function (value) { if (CHOICES.indexOf(Number(value)) >= 0) { seconds = Number(value); try { global.localStorage.setItem(KEY, String(seconds)); } catch (_) {} } }
  };
})(typeof window !== 'undefined' ? window : globalThis);
