'use strict';

// Daily Music (iPhone and Mac): Credits, at the bottom of the Account window.
// A small "Credits & open source" link under "Local Music never requires an account"
// opens a page that credits MineRadio, the open-source project Daily Music is built on,
// plus its license, the third-party components and the music services.
(function (global) {
  var document = global.document;
  if (!document) return;

  var REPO = 'https://github.com/XxHuberrr/Mineradio';
  var SOURCE = 'https://github.com/349736934/dailymusic/tree/chrome-v1.6.4';
  var LRCLIB = 'https://lrclib.net';

  function zh() { return /^zh/i.test(document.documentElement.lang || global.navigator.language || ''); }
  function t(en, cn) { return zh() ? cn : en; }

  function openLink(url) {
    var Native = global.DailyMusicNative;
    if (Native && typeof Native.call === 'function') {
      Native.call('app.openURL', { url: url }).catch(function () {});
    } else {
      try { global.open(url, '_blank', 'noopener'); } catch (_) {}
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function link(label, url) {
    var a = el('a', 'dm-credits-link', label);
    a.href = url;
    a.addEventListener('click', function (event) { event.preventDefault(); openLink(url); });
    return a;
  }
  function section(title) {
    var box = el('section', 'dm-credits-section');
    box.appendChild(el('h3', '', title));
    return box;
  }
  function para(parent, text) { var p = el('p', '', text); parent.appendChild(p); return p; }

  function buildPage() {
    var page = el('div', 'dm-credits-page');
    page.setAttribute('role', 'dialog');
    page.setAttribute('aria-modal', 'true');
    page.setAttribute('aria-label', t('Credits', '致谢'));

    var head = el('div', 'dm-credits-head');
    var back = el('button', 'dm-credits-back', t('‹ Account', '‹ 账户'));
    back.type = 'button';
    back.addEventListener('click', function (event) { event.preventDefault(); event.stopPropagation(); closePage(); });
    head.appendChild(back);
    head.appendChild(el('h2', '', t('Credits', '致谢')));
    page.appendChild(head);

    var body = el('div', 'dm-credits-body');

    var hero = el('div', 'dm-credits-hero');
    hero.appendChild(el('div', 'dm-credits-mark', 'DM'));
    para(hero, t(
      'Daily Music is built on MineRadio, the open-source visual music player created by XxHuberrr. The particle visuals, lyric stage, 3D playlist shelf and much of what you see here come from that project.',
      'Daily Music 基于开源项目 MineRadio 开发。MineRadio 是由 XxHuberrr 创作的沉浸式可视化音乐播放器，你在这里看到的粒子视觉、歌词舞台、3D 歌单架等大部分体验都来自这个项目。'
    ));
    body.appendChild(hero);

    var original = section(t('Original project', '原始项目'));
    var row = para(original, 'MineRadio · ');
    row.appendChild(link('github.com/XxHuberrr/Mineradio', REPO));
    para(original, t(
      'The MineRadio name, MR logo, original interface design, particle visuals and cinematic camera belong to their creator(s). Emily is credited by the original project as a co-creator and the inspiration for the early visual foundation and the "Emily" preset.',
      'MineRadio 名称、MR 标志、原始界面设计、粒子视觉与电影感镜头归其原作者所有。原项目将 Emily 列为早期视觉基础与 “Emily” 预设的共同创作者和灵感来源。'
    ));
    body.appendChild(original);

    var license = section(t('License', '开源许可'));
    para(license, t(
      'The Daily Music player is open-source software distributed under the GNU General Public License, version 3 (GPL-3.0-only). You may share and change it under the terms of that license. The full license and notices are included with the app.',
      'Daily Music 播放器为开源软件，依据 GNU 通用公共许可证第 3 版（GPL-3.0-only）发布。你可以在该许可证的条款下分享和修改它。完整的许可证与声明随 App 一同提供。'
    ));
    var source = para(license, t('Source code for this version: ', '本版本源代码：'));
    source.appendChild(link('github.com/349736934/dailymusic', SOURCE));
    body.appendChild(license);

    var parts = section(t('Open-source components', '开源组件'));
    para(parts, t(
      'Three.js, music-tempo, music-metadata, Transformers.js, ONNX Runtime Web, the Whisper speech model and the OpenCC character table. Each keeps its own license and notices.',
      'Three.js、music-tempo、music-metadata、Transformers.js、ONNX Runtime Web、Whisper 语音模型以及 OpenCC 字表。各组件保留其各自的许可证与声明。'
    ));
    var lyrics = para(parts, t('Synced lyrics: ', '同步歌词：'));
    lyrics.appendChild(link('LRCLIB', LRCLIB));
    body.appendChild(parts);

    var services = section(t('Music services', '音乐服务'));
    para(services, t(
      'Apple Music is a trademark of Apple Inc. Spotify is a trademark of Spotify AB. Daily Music is an independent app and is not affiliated with or endorsed by Apple, Spotify, NetEase Cloud Music or Qishui Music.',
      'Apple Music 是 Apple Inc. 的商标，Spotify 是 Spotify AB 的商标。Daily Music 是独立 App，与 Apple、Spotify、网易云音乐、汽水音乐均无隶属或背书关系。'
    ));
    body.appendChild(services);

    body.appendChild(el('p', 'dm-credits-thanks', t(
      'Thank you to XxHuberrr and everyone who builds in the open.',
      '感谢 XxHuberrr，以及所有坚持开源的创作者。'
    )));

    page.appendChild(body);
    return page;
  }

  var current = null;
  function closePage() {
    if (current) { current.remove(); current = null; }
  }
  function openPage(host) {
    closePage();
    current = buildPage();
    host.appendChild(current);
    var back = current.querySelector('.dm-credits-back');
    if (back) try { back.focus(); } catch (_) {}
  }
  document.addEventListener('keydown', function (event) {
    if (current && event.key === 'Escape') { event.stopPropagation(); closePage(); }
  }, true);

  // Puts the link under the Account footer whenever the Account window is drawn.
  function mount() {
    var footer = document.querySelector('.mineradio-account-footer');
    if (!footer) { closePage(); return; }
    var panel = footer.parentNode;
    if (!panel) return;
    var existing = panel.querySelector('.dm-credits-open');
    if (existing && existing.previousElementSibling === footer) {
      existing.textContent = t('Credits & open source', '致谢与开源');
      return;
    }
    if (existing) existing.remove();
    var button = el('button', 'dm-credits-open', t('Credits & open source', '致谢与开源'));
    button.type = 'button';
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (global.getComputedStyle(panel).position === 'static') panel.style.position = 'relative';
      openPage(panel);
    });
    footer.parentNode.insertBefore(button, footer.nextSibling);
  }

  var scheduled = false;
  new MutationObserver(function () {
    if (scheduled) return;
    scheduled = true;
    global.requestAnimationFrame(function () { scheduled = false; mount(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') {
    global.MineRadioI18n.subscribe(function () {
      mount();
      if (current) { var host = current.parentNode; openPage(host); }
    });
  }
  mount();
})(typeof window !== 'undefined' ? window : globalThis);
