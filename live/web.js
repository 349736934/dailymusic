'use strict';
/* Daily Music web version: a start card, a demo song, and a way to get the full version.
   Everything else on the page is the app itself. */
(function (g) {
  var d = document, STORE = 'https://chromewebstore.google.com/detail/mineradio-local/ebedknclnfgfbfdbcefeaoebaaokffah';
  var phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  function zh() { return /^zh/i.test(d.documentElement.lang || ''); }
  function t(en, cn) { return zh() ? cn : en; }
  try { if (new URLSearchParams(location.search).get('lang') === 'zh' && g.MineRadioI18n && g.MineRadioI18n.setLocale) g.MineRadioI18n.setLocale('zh-CN'); } catch (_) {}

  var css = d.createElement('style');
  css.textContent =
    '@media(max-width:640px){.mineradio-language-control,#mineradio-account-entry{position:relative!important;top:60px!important;left:54px!important}#top-right{pointer-events:none}#top-right>*{pointer-events:auto}#upload-tip{display:none!important}}' +
    '#dmw{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:20px;background:#030713b8;font:400 17px/1.5 Onest,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#fff;transition:opacity .35s}' +
    '#dmw[hidden]{display:none}#dmw.off{opacity:0;pointer-events:none}' +
    '#dmw section{width:min(460px,100%);padding:34px 32px 28px;border-radius:32px;background:linear-gradient(180deg,#a9c8ff2e,#a9c8ff12),#070e22d9;-webkit-backdrop-filter:blur(28px);backdrop-filter:blur(28px);box-shadow:inset 0 0 0 1px #a9c8ff33,inset 0 1px 0 #d6e6ff66,0 0 90px #2f74f04d}' +
    '#dmw img{display:block;height:34px;width:auto;margin-bottom:22px}#dmw h1{margin:0;font-size:30px;line-height:1.15;font-weight:600;letter-spacing:-.02em}#dmw p{margin:12px 0 0;color:#c9d8f7c9}' +
    '#dmw button{display:block;width:100%;min-height:52px;margin-top:12px;border:0;border-radius:26px;font:inherit;font-weight:600;cursor:pointer;background:#a9c8ff26;color:#fff}#dmw button:first-of-type{margin-top:26px;background:#eaf2ff;color:#071331}' +
    '#dmw button:hover{background:#a9c8ff40}#dmw button:first-of-type:hover{background:#c7ddff}#dmw button:focus-visible,#dmw-get:focus-visible{outline:3px solid #8fc0ff;outline-offset:3px}#dmw small{display:block;margin-top:18px;font-size:14px;line-height:1.5;color:#c9d8f799}#dmw small a{color:#a9cdff}#dmw small+small{margin-top:8px}' +
    '#dmw button[disabled]{opacity:.6;cursor:default}' +
    '#dmw-get{display:inline-flex;align-items:center;min-height:38px;padding:0 18px;border-radius:19px;background:#eaf2ff;color:#071331!important;font:600 14px/1 Onest,-apple-system,"PingFang SC",sans-serif;text-decoration:none;white-space:nowrap}';
  d.head.appendChild(css);

  /* a preview should go straight to the music: study the beat without asking first */
  if (typeof g.openLocalBeatModal === 'function') {
    var ask = g.openLocalBeatModal;
    g.openLocalBeatModal = function () { ask.apply(this, arguments); var go = d.getElementById('local-beat-start-btn'); if (go) go.click(); closeGsapModal(d.getElementById('local-beat-modal')); };
  }

  /* lyrics start at a size that fits the window; the person can change it in Visuals */
  try { if (!g.localStorage.getItem('dm-web-visited')) { fx.lyricScale = g.innerWidth < g.innerHeight ? .35 : .72; g.localStorage.setItem('dm-web-visited', '1'); } } catch (_) {}

  var card = d.createElement('div'); card.id = 'dmw';
  card.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="dmw-h"><img src="../../img/dm.png" alt=""><h1 id="dmw-h"></h1><p></p><button type="button"></button><button type="button"></button><button type="button"></button><small></small><small><a href="../../terms.html" target="_blank" rel="noopener"></a></small></section>';
  d.body.appendChild(card);
  var demo = card.querySelectorAll('button')[0], own = card.querySelectorAll('button')[1], apple = card.querySelectorAll('button')[2];
  function words() {
    card.querySelector('h1').textContent = t('Try Daily Music here', '在网页里试试 Daily Music');
    card.querySelector('p').textContent = t('This is the real app, running in your browser. Nothing to install.', '这就是真正的应用，直接在浏览器里运行，不用安装。');
    demo.textContent = t('Play the demo song', '播放示例歌曲'); own.textContent = t('Choose my own songs', '选择我自己的歌'); apple.textContent = t('Sign in to Apple Music', '登录 Apple Music');
    card.querySelector('small').textContent = t('Your own songs stay in this browser. Full Apple Music songs need a subscription. Google sync and automatic captions are in the Chrome extension.', '你自己的歌曲只保存在这个浏览器里。播放完整的 Apple Music 歌曲需要订阅。Google 同步和自动字幕在 Chrome 扩展中提供。');
    var law = card.querySelector('small a'); law.textContent = t('Copyright and disclaimer', '版权与声明'); law.href = t('../../terms.html', '../../zh/terms.html');
    if (get) get.textContent = phone ? t('About the app', '了解应用') : t('Add to Chrome', '添加到 Chrome');
  }
  function agree() { try { g.localStorage.setItem('mineradio-local-data-consent-v1', 'accepted-1.2'); } catch (_) {} }
  function close() { card.classList.add('off'); setTimeout(function () { card.hidden = true; }, 380); }
  demo.onclick = async function () {
    agree(); demo.disabled = true; demo.textContent = t('Loading the song…', '正在加载歌曲…');
    try {
      var blob = await fetch('../../web/harbour-lights.mp3').then(function (r) { if (!r.ok) throw 0; return r.blob(); });
      var dt = new DataTransfer(); dt.items.add(new File([blob], 'Harbour Lights.mp3', { type: 'audio/mpeg', lastModified: 1798000000000 }));
      var input = d.getElementById('file-input'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); close();
    } catch (_) { demo.disabled = false; demo.textContent = t("The song didn't load. Try again", '歌曲没有加载成功，请重试'); }
  };
  own.onclick = function () { agree(); close(); d.getElementById('file-input').click(); };
  apple.onclick = function () { close(); if (g.DailyMusicAppleMusic) g.DailyMusicAppleMusic.open(); };
  card.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  /* the way to the full version sits beside the Account button */
  var get = null;
  function top() {
    Array.from(d.querySelectorAll('button')).forEach(function (b) {
      if (get || phone || b.closest('[role=dialog],#dmw') || !/^(Account|账号|账户)$/.test((b.textContent || '').trim())) return;
      get = d.createElement('a'); get.id = 'dmw-get'; get.href = phone ? '../../index.html' : STORE;
      if (!phone) { get.target = '_blank'; get.rel = 'noopener'; }
      b.after(get); words();
    });
  }
  words(); top(); new MutationObserver(function () { top(); }).observe(d.body, { childList: true, subtree: true });
  new MutationObserver(words).observe(d.documentElement, { attributes: true, attributeFilter: ['lang'] });
  if (/[?&]apple=1/.test(location.search)) { card.hidden = true; setTimeout(function () { if (g.DailyMusicAppleMusic) g.DailyMusicAppleMusic.open(); }, 1200); }
  else demo.focus();
})(window);
