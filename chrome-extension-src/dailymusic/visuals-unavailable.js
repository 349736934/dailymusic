'use strict';
// Chrome refused 3D graphics: say so once the app is open, and how to get the visuals back.
(function (global) {
  if (!global.MineRadioVisualsUnavailable) return;
  var document = global.document;
  function t(key, fallback) { return typeof global.mineRadioT === 'function' ? global.mineRadioT(key, fallback) : fallback; }
  function show() {
    if (document.getElementById('dm-visuals-unavailable')) return;
    var box = document.createElement('section');
    box.id = 'dm-visuals-unavailable';
    box.className = 'dm-note';
    box.setAttribute('role', 'status');
    var title = document.createElement('strong'), body = document.createElement('p'), ok = document.createElement('button');
    ok.type = 'button';
    function words() {
      title.textContent = t('visuals.unavailable.title', '3D 视觉效果已关闭');
      body.textContent = t('visuals.unavailable.body', '音乐仍可正常播放。');
      ok.textContent = t('visuals.unavailable.ok', '好');
    }
    words();
    if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') global.MineRadioI18n.subscribe(words);
    ok.addEventListener('click', function () { box.remove(); });
    box.append(title, body, ok);
    document.body.appendChild(box);
  }
  (function wait() {
    if (document.body && !document.body.classList.contains('splash-active')) global.setTimeout(show, 900);
    else global.setTimeout(wait, 300);
  })();
})(window);
