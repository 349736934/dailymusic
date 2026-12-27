(function preloadMineRadioUiMode() {
  var root = document.documentElement;
  var localEdition = !!(
    window.__MINERADIO_LOCAL_EDITION__ === true ||
    root.dataset.mineradioEdition === 'local'
  );
  var savedMode = null;
  try {
    if (localStorage.getItem('mineradio-startup-fast-skip-v1') === '1') {
      root.classList.add('startup-fast-skip-preload');
    }
    savedMode = localStorage.getItem('mineradio-diy-player-mode-v1');
  } catch (e) { }
  var diyMode = savedMode === '1' || (savedMode == null && localEdition);
  root.classList.add(diyMode ? 'diy-mode-preload' : 'simple-mode-preload');
})();
