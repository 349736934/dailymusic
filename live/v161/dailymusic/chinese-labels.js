'use strict';
// Daily Music — Chinese labels.
// A few labels are written in English straight into the interface. When the app language is
// Chinese they are shown in Chinese, and put back when it changes. Only these exact interface
// labels are touched, never song, artist or lyric text.
(function (global) {
  var KEYS = { Space: '空格', Left: '←', Right: '→', Up: '↑', Down: '↓' };
  var TEXT = [
    ['.splash-sub', { 'private visual radio': '私人视觉电台' }],
    ['.cover-color-head span', { 'Cover Picker': '封面取色' }],
    ['#color-lab-title', { Color: '颜色' }],
    ['#sonic-audio-monitor-label', { 'AUTO 1-4': '自动 1-4' }],
    ['.lyric-swatch.auto', { AUTO: '自动' }],
    ['[data-font]', { Serif: '衬线', Gothic: '哥特', Editorial: '杂志', Humanist: '人文' }],
    ['small', { 'Patch Bay': '接线台' }],
    ['.route-node-kicker', { SOURCE: '音源' }],
    ['.route-node-text b', { 'Mineradio Player': 'Daily Music 播放器' }],
    ['.wallpaper-engine-kicker', { 'LOCAL WALLPAPER LIBRARY': '本地壁纸库', 'PROJECT PROPERTIES': '项目属性' }],
    ['.update-kicker', { MINERADIO: 'Daily Music' }],
    ['#update-modal-title', { 'New release': '新版本' }],
    ['.cuefield-feedback-kicker', { 'CUEFIELD · LOCAL FEEDBACK': 'CUEFIELD · 本地反馈' }],
    ['.cookie-export-kicker', { 'LOGIN COOKIE': '登录 COOKIE' }],
    ['#visual-guide-kicker', { Guide: '引导' }],
    ['.home-insight-kicker', { 'PLATFORM PICKS · 平台推荐': '平台推荐' }],
    ['#home-weather-kicker, .home-weather-kicker', { 'Mineradio · Your Library': 'Daily Music · 您的音乐库' }]
  ];
  var ATTR = [
    ['#desktop-titlebar', 'aria-label', { 'window controls': '窗口控制' }],
    ['.amb-browser', 'aria-label', { 'Music library': '音乐库' }],
    ['.login-provider-sort-handle', 'title', { 'Drag to sort': '拖动排序' }],
    ['.login-provider-sort-handle', 'aria-label', { 'Drag to sort': '拖动排序' }],
    ['.lyric-color-picker', 'title', { 'WE theme color': '主题色', 'WE terrain base': '地形底色', 'WE warm body': '暖色主体', 'WE upper highlight': '上部高光', 'WE ripple light': '波纹光', 'WE peak highlight': '峰顶高光' }]
  ];
  var changed = new Map(); // node -> { read, write, en, zh }
  function chinese() { return global.MineRadioI18n && global.MineRadioI18n.getLocale() === 'zh-CN'; }
  function put(node, name, en, zh) {
    var rec = changed.get(node) || {};
    rec[name] = { en: en, zh: zh }; changed.set(node, rec);
    if (name === 'text') node.nodeValue = zh; else node.setAttribute(name, zh);
  }
  function apply() {
    if (!chinese()) return;
    TEXT.forEach(function (rule) {
      document.querySelectorAll(rule[0]).forEach(function (el) {
        el.childNodes.forEach(function (n) {
          var value = n.nodeType === 3 && n.nodeValue.trim();
          if (value && Object.prototype.hasOwnProperty.call(rule[1], value)) put(n, 'text', n.nodeValue, n.nodeValue.replace(value, rule[1][value]));
        });
      });
    });
    ATTR.forEach(function (rule) {
      document.querySelectorAll(rule[0]).forEach(function (el) {
        var value = el.getAttribute(rule[1]);
        if (Object.prototype.hasOwnProperty.call(rule[2], value)) put(el, rule[1], value, rule[2][value]);
      });
    });
    document.querySelectorAll('.hotkey-key').forEach(function (el) {
      var n = el.firstChild, value = n && n.nodeType === 3 && n.nodeValue;
      if (!value) return;
      var zh = value.split(' + ').map(function (k) { return KEYS[k.trim()] || k; }).join(' + ');
      if (zh !== value) put(n, 'text', value, zh);
    });
  }
  function restore() {
    changed.forEach(function (rec, node) {
      Object.keys(rec).forEach(function (name) {
        var now = name === 'text' ? node.nodeValue : node.getAttribute(name);
        if (now !== rec[name].zh) return;
        if (name === 'text') node.nodeValue = rec[name].en; else node.setAttribute(name, rec[name].en);
      });
    });
    changed.clear();
  }
  var timer = null;
  function schedule() { if (!timer && chinese()) timer = setTimeout(function () { timer = null; apply(); }, 200); }
  function start() {
    apply();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    if (global.MineRadioI18n) global.MineRadioI18n.subscribe(function (locale) { if (locale === 'zh-CN') apply(); else restore(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(window);
