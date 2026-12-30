'use strict';

(function publishMineRadioGoogleSyncCompatibility(global) {
  global.MineRadioGoogleSyncUI = Object.freeze({
    open: function () { if (global.MineRadioAccountUI) return global.MineRadioAccountUI.open('google'); },
    close: function () { if (global.MineRadioAccountUI) return global.MineRadioAccountUI.close(); },
    render: function () { if (global.MineRadioAccountUI) return global.MineRadioAccountUI.render(); },
  });
})(window);
