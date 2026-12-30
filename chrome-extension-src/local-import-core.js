(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MineRadioLocalImportCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function mergeExplicitImports(existing, imported, keyFor, isPlayable) {
    var queue = (Array.isArray(existing) ? existing : []).slice();
    var additions = Array.isArray(imported) ? imported.filter(Boolean) : [];
    var identify = typeof keyFor === 'function' ? keyFor : function (item) { return String(item && item.id || ''); };
    var playable = typeof isPlayable === 'function'
      ? isPlayable
      : function (item) { return !!item && item.localMissing !== true && item.playable !== false; };
    var importedIndexes = [];
    var selectedIndex = -1;

    additions.forEach(function (track) {
      var key = String(identify(track) || '');
      var index = key ? queue.findIndex(function (candidate) { return String(identify(candidate) || '') === key; }) : -1;
      if (index >= 0) queue[index] = track;
      else {
        queue.push(track);
        index = queue.length - 1;
      }
      importedIndexes.push(index);
      if (selectedIndex < 0 && playable(track)) selectedIndex = index;
    });

    return { queue: queue, selectedIndex: selectedIndex, importedIndexes: importedIndexes };
  }

  return Object.freeze({ mergeExplicitImports: mergeExplicitImports });
});
