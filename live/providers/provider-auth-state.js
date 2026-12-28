'use strict';

(function initializeMineRadioProviderAuthState(global) {
  var transitions = Object.freeze({
    'logged-out': [],
    'initializing': ['restoring-session', 'logged-out', 'failed'],
    'requesting-login': ['qr-generating', 'failed', 'expired'],
    'qr-generating': ['qr-ready', 'failed', 'expired'],
    'qr-ready': ['waiting-for-scan', 'failed', 'expired'],
    'waiting-for-scan': ['scanned', 'waiting-for-phone-confirmation', 'authorized', 'failed', 'expired'],
    'scanned': ['waiting-for-phone-confirmation', 'authorized', 'failed', 'expired'],
    'waiting-for-phone-confirmation': ['authorized', 'failed', 'expired'],
    'authorized': ['loading-profile', 'failed'],
    'loading-profile': ['connected', 'failed'],
    'connected': [],
    'restoring-session': ['authorized', 'logged-out', 'failed'],
    'expired': [],
    'failed': [],
    'logging-out': ['logged-out', 'failed']
  });
  var starts = ['initializing', 'requesting-login', 'restoring-session', 'logging-out'];

  function create(providerId) {
    var provider = String(providerId || '');
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(provider)) throw new TypeError('Invalid authentication provider');
    var sequence = 0;
    var phase = 'logged-out';
    var attemptId = provider + ':0';

    function snapshot() {
      return Object.freeze({ providerId: provider, attemptId: attemptId, phase: phase });
    }

    function createAttempt(initialPhase) {
      if (starts.indexOf(initialPhase) < 0) throw new TypeError('Invalid authentication entry phase');
      attemptId = provider + ':' + (++sequence);
      phase = initialPhase;
      return attemptId;
    }

    function transition(id, nextPhase) {
      if (id !== attemptId || !Object.prototype.hasOwnProperty.call(transitions, nextPhase)) return false;
      if (nextPhase === phase) return true;
      if (transitions[phase].indexOf(nextPhase) < 0) return false;
      phase = nextPhase;
      return true;
    }

    return Object.freeze({
      createAttempt: createAttempt,
      transition: transition,
      isCurrentAttempt: function (id) { return id === attemptId; },
      cancel: function () { attemptId = provider + ':' + (++sequence); phase = 'logged-out'; return snapshot(); },
      snapshot: snapshot
    });
  }

  global.MineRadioProviderAuthState = Object.freeze({ AUTH_PHASES: Object.freeze(Object.keys(transitions)), create: create });
})(window);
