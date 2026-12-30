'use strict';
// Lyrics come from LRCLIB, and looking a song up tells LRCLIB its name, so Daily Music asks once:
// the first time a song without lyrics plays. The Lyrics panel has the switch afterwards.
(function (global) {
  var document = global.document, lyrics = global.MineRadioLrclib;
  if (!document || !lyrics || lyrics.hasChosen()) return;
  var card = null;
  function t(key, fallback) { return typeof global.mineRadioT === 'function' ? global.mineRadioT(key, fallback) : fallback; }
  function current() { return Array.isArray(global.playQueue) && typeof global.currentIdx === 'number' ? global.playQueue[global.currentIdx] : null; }
  function close() { if (card) card.remove(); card = null; }
  function choose(on) {
    close(); clearInterval(watch);
    lyrics.setEnabled(on).then(function () {
      if (typeof global.showToast === 'function') global.showToast(on ? t('lyrics.offerOn', '正在查找歌词') : t('lyrics.offerOff', '可随时在歌词面板中开启'));
    });
  }
  function show() {
    card = document.createElement('section');
    card.id = 'dm-lyrics-offer'; card.className = 'dm-note';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'dm-lyrics-offer-title');
    var title = document.createElement('strong'), body = document.createElement('p'), row = document.createElement('div');
    var yes = document.createElement('button'), no = document.createElement('button');
    title.id = 'dm-lyrics-offer-title'; row.className = 'dm-note-row';
    yes.type = no.type = 'button'; no.className = 'quiet';
    yes.setAttribute('data-lyrics-offer', 'yes'); no.setAttribute('data-lyrics-offer', 'no');
    function words() {
      title.textContent = t('lyrics.offerTitle', '显示歌词？');
      body.textContent = t('lyrics.offerBody', 'Daily Music 会在免费的社区歌词库 LRCLIB 中查找同步歌词。只发送歌名、歌手、专辑和时长，绝不发送音频。');
      yes.textContent = t('lyrics.offerYes', '显示歌词'); no.textContent = t('lyrics.offerNo', '暂不');
    }
    words();
    if (global.MineRadioI18n && typeof global.MineRadioI18n.subscribe === 'function') global.MineRadioI18n.subscribe(words);
    yes.addEventListener('click', function () { choose(true); });
    no.addEventListener('click', function () { choose(false); });
    row.append(yes, no); card.append(title, body, row);
    document.body.appendChild(card);
  }
  var watch = setInterval(function () {
    if (lyrics.hasChosen()) { close(); clearInterval(watch); return; }
    if (card || document.body.classList.contains('splash-active') || document.querySelector('.mineradio-local-consent, #dm-visuals-unavailable')) return;
    var song = current(), media = global.audio;
    if (!song || song.type === 'apple-music' || song.appleMusicId || !media || media.paused || !(media.currentTime > 1.5)) return;
    var own = /sidecar|embedded|custom/.test(String(song.lyricSource || ''));
    if (own && song.lyric) return;
    show();
  }, 1000);
})(window);
