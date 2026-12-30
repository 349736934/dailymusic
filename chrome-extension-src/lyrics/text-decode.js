'use strict';
// Lyric files and older song tags come in many encodings. This turns them back into readable text.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioTextDecode = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // The most used characters in lyrics, to tell simplified (GBK) from traditional (Big5) text.
  var COMMON = new Set('的一是不了在人有我他这這个個们們中来來上大为為和国國地到以说說时時要就出会會可也你对對生能而子那得于於着著下自之年过過发發后後作里裡裏用道行所然家种種事成方多经經么麼去法学學如都同现現当當没沒动動面起看定天分还還进進好小部其些主样樣理心她本前开開但因只从從想实實爱愛情梦夢风風雨夜花海泪淚笑哭唱歌听聽见見回忆憶让讓谁誰给給快乐樂再把被最又很吗嗎吧啊呢啦已走等光手眼星月云雲空远遠近离離别別永世界长長安静靜温溫柔忘记記曾经爱你寂寞孤单單身边邊知道今明日词詞曲编編制製');

  function decode(bytes, label) {
    try { return new TextDecoder(label, { fatal: true }).decode(bytes); } catch (_) { return null; }
  }
  function share(text, test) {
    var hits = 0, total = 0;
    for (var ch of text) { if (ch.codePointAt(0) < 0x80) continue; total += 1; if (test(ch)) hits += 1; }
    return total ? hits / total : 0;
  }

  /** Text of a lyrics file: UTF-8, UTF-16, GBK, Big5, Shift JIS or EUC-KR. */
  function decodeBytes(data) {
    var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    // UTF-16 without a mark: every other byte of the time tags is zero.
    var head = bytes.subarray(0, 200), odd = 0, even = 0;
    head.forEach(function (value, index) { if (!value) { if (index % 2) odd += 1; else even += 1; } });
    if (odd > head.length / 5) return new TextDecoder('utf-16le').decode(bytes);
    if (even > head.length / 5) return new TextDecoder('utf-16be').decode(bytes);
    var utf8 = decode(bytes, 'utf-8');
    if (utf8 !== null) return utf8.replace(/^\uFEFF/, '');
    var common = function (ch) { return COMMON.has(ch); };
    var best = null;
    [
      ['gb18030', common, 1],
      ['big5', common, 1],
      ['shift_jis', function (ch) { return /[\u3041-\u3096\u30a1-\u30fa\u30fc]/.test(ch); }, 1],
      ['euc-kr', function (ch) { return /[\uac00-\ud7a3]/.test(ch); }, 0.6]
    ].forEach(function (option) {
      var text = decode(bytes, option[0]);
      if (text === null) return;
      var score = share(text, option[1]) * option[2];
      if (!best || score > best.score) best = { text: text, score: score };
    });
    if (best && best.score >= 0.12) return best.text;
    // A cut-off last character shouldn't cost the whole file, and Western files have few high bytes.
    return new TextDecoder(western(bytes) ? 'windows-1252' : 'gb18030').decode(bytes);
  }
  function western(bytes) {
    var high = 0;
    bytes.forEach(function (value) { if (value > 0x7f) high += 1; });
    return high < bytes.length * 0.15;
  }

  /**
   * Tags often hold UTF-8 or GBK labelled as Western text, so 晴天 arrives as "æ\u0099´å¤©" or "ÇçÌì".
   * Ordinary accents are neither valid UTF-8 nor pairs of common Chinese characters, so they stay.
   */
  function repair(value) {
    var text = String(value == null ? '' : value);
    if (!/[\u0080-\u00ff]/.test(text) || /[^\u0000-\u00ff]/.test(text)) return text;
    var bytes = Uint8Array.from(text, function (c) { return c.charCodeAt(0); });
    var utf8 = decode(bytes, 'utf-8');
    if (utf8 !== null) return utf8;
    var runs = text.match(/[\u0080-\u00ff]+/g), high = runs.join('').length;
    if (!runs.every(function (run) { return run.length % 2 === 0; }) || high < 4) return text;
    var frequent = 0;
    runs.forEach(function (run) {
      for (var i = 0; i < run.length; i += 2) {
        var lead = run.charCodeAt(i);
        // GB2312 keeps its everyday characters, and its punctuation, in these rows.
        if (run.charCodeAt(i + 1) >= 0xa1 && (lead >= 0xb0 && lead <= 0xd7 || lead === 0xa1 || lead === 0xa3)) frequent += 1;
      }
    });
    if (frequent < high / 2 * 0.7) return text;
    // A short run of capitals only, such as ÀÉÈÙ, is a Western word.
    if (high < 8 && /^[\u00c0-\u00de]+$/.test(runs.join(''))) return text;
    var chinese = decode(bytes, 'gb18030');
    return chinese !== null && !/[^\u0000-\u007f\u2010-\u203b\u3000-\u303f\u4e00-\u9fff\uff00-\uffef\u00b7]/.test(chinese) ? chinese : text;
  }

  return Object.freeze({ decodeBytes: decodeBytes, repair: repair });
});
