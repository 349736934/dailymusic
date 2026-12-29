'use strict';

(function initializeMineRadioAccountUI(global) {
  var registry = global.MineRadioMusicProviders;
  var api = global.MineRadioI18n;
  if (!registry || !api || !global.document) return;

  var STORAGE_KEY = 'mineradio-account-provider-v1';
  var PRIMARY_PRESENTATION_ORDER = Object.freeze(['netease', 'qishui', 'qq', 'kugou']);
  var SECONDARY_PRESENTATION_ORDER = Object.freeze(['spotify', 'apple-music']);
  var PRESENTATION_ORDER = PRIMARY_PRESENTATION_ORDER.concat(SECONDARY_PRESENTATION_ORDER);
  // The first card in the login panel: Google sync in Chrome. The Mac app pins
  // Apple Music instead and leaves Google sync out.
  var HIDDEN_PROVIDER_IDS = Object.freeze((global.MineRadioAccountHiddenProviderIds || []).map(String));
  var PINNED_FIRST_ID = String(global.MineRadioAccountPinnedFirstId || 'google');
  // The app can fix the order of the services (the Mac and iPhone apps: Apple Music,
  // Spotify, 汽水音乐, 网易云音乐); the rest follow in the usual order.
  var FIXED_ORDER = Array.isArray(global.MineRadioAccountProviderOrder) ? global.MineRadioAccountProviderOrder.map(String) : null;
  var LOGIN_NODE_ORDER = Object.freeze((FIXED_ORDER || []).concat(['google'], PRIMARY_PRESENTATION_ORDER, SECONDARY_PRESENTATION_ORDER).reduce(function (list, id) {
    if (id !== PINNED_FIRST_ID && HIDDEN_PROVIDER_IDS.indexOf(id) < 0 && list.indexOf(id) < 0) list.push(id);
    return list;
  }, [PINNED_FIRST_ID]));
  // When Google is the only account (the Chrome extension), the panel is just the two
  // dots: drag (or click) Google onto DM to sign in. No drawer, no service list.
  var SIMPLE_GOOGLE = LOGIN_NODE_ORDER.length === 1 && LOGIN_NODE_ORDER[0] === 'google';
  // The Mac app also keeps the panel to the dots alone: no "Account connection" section below.
  var NO_DRAWER = SIMPLE_GOOGLE || global.MineRadioAccountNoDrawer === true;
  // Online services shown as Coming Soon in this release: no login, no network.
  var COMING_SOON_PROVIDER_IDS = Object.freeze(global.MineRadioComingSoonProviderIds || ['netease', 'spotify', 'apple-music']);
  var ORDER_KEY = 'mineradio-account-order-v1';
  var HIDDEN_KEY = 'mineradio-account-hidden-summary-v1';
  var providerOrder = readPresentationList(ORDER_KEY, true);
  var hiddenSummaryIds = readPresentationList(HIDDEN_KEY, false);
  var PRESENTATION_ONLY = Object.freeze({
    netease: { status: 'coming_soon' },
    spotify: { status: 'coming_soon' },
    'apple-music': { status: 'coming_soon' },
    qishui: { status: 'coming_soon' },
    kugou: { status: 'coming_soon' },
    qq: { status: 'blocked_by_provider' },
  });
  var selectedId = readSelection();
  var searchProviderId = 'all';
  var openState = false;
  var drawerOpen = false;
  var pendingProviderId = '';
  var workflowDrag = null;
  var view = emptyView();
  var recordMap = new Map();
  var providerUnsubscribe = null;
  var entry = null;
  var summary = null;
  var modal = null;
  var GOOGLE_CONSENT_KEY = 'mineradio-google-backup-consent-v1';
  var GOOGLE_CONSENT_VERSION = 'accepted-1.5.5';
  var googleConsentPromise = null;
  var googleRuntime = createGoogleRuntime();
  if (googleRuntime) global.MineRadioGoogleSync = googleRuntime;
  var googleInitializePromise = null;

  function t(key, params) { return api.t(key, params); }
  function emptyView() { return { kind: '', items: [], sections: [], titleKey: '', loading: false, error: '' }; }

  function readPresentationList(key, complete) {
    var values = [];
    // With a fixed order, an order saved by an older version doesn't override it.
    if (!(complete && FIXED_ORDER)) {
      try { values = JSON.parse(global.localStorage && global.localStorage.getItem(key) || '[]'); } catch (_) {}
    }
    if (!Array.isArray(values)) values = [];
    var result = values.filter(function (id, index) { return LOGIN_NODE_ORDER.indexOf(id) >= 0 && values.indexOf(id) === index; });
    if (complete) {
      LOGIN_NODE_ORDER.forEach(function (id) { if (result.indexOf(id) < 0) result.push(id); });
      result = [PINNED_FIRST_ID].concat(result.filter(function (id) { return id !== PINNED_FIRST_ID; }));
    }
    return result;
  }

  function savePresentation(key, value) {
    try { if (global.localStorage) global.localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }

  function moveProvider(id, direction) {
    var index = providerOrder.indexOf(id);
    var target = index + (direction < 0 ? -1 : 1);
    if (id === PINNED_FIRST_ID || index < 0 || target < 1 || target >= providerOrder.length) return false;
    providerOrder.splice(index, 1);
    providerOrder.splice(target, 0, id);
    savePresentation(ORDER_KEY, providerOrder);
    render();
    return true;
  }

  function setSummaryVisible(id, visible) {
    if (LOGIN_NODE_ORDER.indexOf(id) < 0) return false;
    hiddenSummaryIds = hiddenSummaryIds.filter(function (value) { return value !== id; });
    if (!visible) hiddenSummaryIds.push(id);
    savePresentation(HIDDEN_KEY, hiddenSummaryIds);
    render();
    return true;
  }

  // ---------- Consent before anything is sent to Google Drive ----------
  function hasGoogleBackupConsent() {
    try { return global.localStorage.getItem(GOOGLE_CONSENT_KEY) === GOOGLE_CONSENT_VERSION; } catch (_) { return false; }
  }

  function clearGoogleBackupConsent() {
    try { global.localStorage.removeItem(GOOGLE_CONSENT_KEY); } catch (_) {}
  }

  // Says what is uploaded, where it goes and how to remove it. Resolves true only
  // when the person clicks the agree button; Escape and Cancel both mean no.
  function askGoogleBackupConsent() {
    if (hasGoogleBackupConsent()) return Promise.resolve(true);
    if (googleConsentPromise) return googleConsentPromise;
    googleConsentPromise = new Promise(function (resolve) {
      var overlay = make('div', 'mineradio-local-consent');
      overlay.setAttribute('data-google-consent', 'dialog');
      var dialog = make('section', 'mineradio-local-consent-card');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'google-consent-title');
      dialog.setAttribute('aria-describedby', 'google-consent-body');
      var title = make('h2', '', t('googleConsent.title'));
      title.id = 'google-consent-title';
      var body = make('div', '');
      body.id = 'google-consent-body';
      ['uploads', 'where', 'control'].forEach(function (name) { body.appendChild(make('p', '', t('googleConsent.' + name))); });
      var actions = make('div', 'mineradio-local-consent-actions');
      var policy = make('a', '', t('privacy.policy'));
      policy.href = '../../chrome-privacy.html#google-backup';
      policy.target = '_blank';
      policy.rel = 'noopener';
      var cancel = make('button', '', t('dialogs.cancel'));
      cancel.type = 'button';
      cancel.setAttribute('data-google-consent', 'cancel');
      var accept = make('button', 'primary', t('googleConsent.agree'));
      accept.type = 'button';
      accept.setAttribute('data-google-consent', 'accept');
      var previousFocus = document.activeElement;
      function finish(accepted) {
        if (accepted) { try { global.localStorage.setItem(GOOGLE_CONSENT_KEY, GOOGLE_CONSENT_VERSION); } catch (_) {} }
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
        googleConsentPromise = null;
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
        resolve(accepted && hasGoogleBackupConsent());
      }
      function onKey(event) {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); return; }
        if (event.key !== 'Tab') return;
        var stops = [policy, cancel, accept];
        var at = stops.indexOf(document.activeElement);
        event.preventDefault();
        event.stopPropagation();
        stops[(at + (event.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
      }
      cancel.addEventListener('click', function () { finish(false); });
      accept.addEventListener('click', function () { finish(true); });
      document.addEventListener('keydown', onKey, true);
      actions.append(policy, cancel, accept);
      dialog.append(title, body, actions);
      overlay.appendChild(dialog);
      document.body.appendChild(overlay);
      cancel.focus();
    });
    return googleConsentPromise;
  }

  function createGoogleRuntime() {
    var factory = global.MineRadioGoogleSyncRuntimeModule;
    if (!factory || !global.MineradioLocal || !global.chrome) return null;
    try { return factory.create({ chrome: global.chrome, local: global.MineradioLocal, fetch: global.MineradioLocal.googleDriveFetch, hasConsent: hasGoogleBackupConsent }); } catch (_) { return null; }
  }

  function capabilitiesFor(providerId, descriptor) {
    var provider = registry.get(providerId);
    if (provider && typeof provider.getCapabilities === 'function') {
      try { return provider.getCapabilities() || {}; } catch (_) {}
    }
    if (provider && typeof provider.getState === 'function') {
      try {
        var state = provider.getState() || {};
        if (state.capabilities) return state.capabilities;
      } catch (_) {}
    }
    return descriptor && descriptor.capabilities || {};
  }

  // A service implemented outside this panel (Apple Music in the Mac app)
  // supplies its own status and opens its own window.
  function externalProvider(providerId) {
    var registryOfExternal = global.MineRadioExternalProviders;
    var external = registryOfExternal && registryOfExternal[String(providerId || '')];
    return external && typeof external.getState === 'function' && typeof external.open === 'function' ? external : null;
  }

  function isComingSoon(providerId) {
    if (externalProvider(providerId)) return false;
    return COMING_SOON_PROVIDER_IDS.indexOf(String(providerId || '')) >= 0;
  }

  function stateFor(providerId, descriptor) {
    var external = externalProvider(providerId);
    if (external) {
      try { return external.getState() || { status: 'signed_out' }; } catch (_) { return { status: 'signed_out' }; }
    }
    if (isComingSoon(providerId)) return PRESENTATION_ONLY[providerId] || { status: 'coming_soon' };
    var provider = registry.get(providerId);
    if (provider && typeof provider.getState === 'function') {
      try { return provider.getState() || {}; } catch (_) {}
    }
    return descriptor && descriptor.state || PRESENTATION_ONLY[providerId] || { status: 'unavailable' };
  }

  function registryDescriptors() {
    var descriptors = [];
    if (typeof registry.listDescriptors === 'function') {
      try { descriptors = Array.from(registry.listDescriptors()); } catch (_) {}
    }
    if (!descriptors.length) {
      PRESENTATION_ORDER.forEach(function (id) {
        var provider = registry.get(id);
        if (provider) descriptors.push({ id: id, displayNameKey: provider.displayNameKey, capabilities: capabilitiesFor(id), state: stateFor(id) });
      });
    }
    return descriptors;
  }

  function accountDescriptors() {
    var byId = new Map();
    registryDescriptors().forEach(function (descriptor) {
      if (descriptor && descriptor.id && descriptor.id !== 'local') byId.set(descriptor.id, descriptor);
    });
    PRESENTATION_ORDER.forEach(function (id) {
      if (!byId.has(id)) byId.set(id, { id: id, displayNameKey: 'providers.' + id + '.name', capabilities: {}, state: PRESENTATION_ONLY[id] || { status: 'unavailable' }, presentationOnly: true });
    });
    var ordered = PRESENTATION_ORDER.map(function (id) { return byId.get(id); }).filter(Boolean);
    byId.forEach(function (descriptor, id) {
      if (PRESENTATION_ORDER.indexOf(id) < 0) ordered.push(descriptor);
    });
    var all = [{ id: 'google', displayNameKey: 'account.providers.google', google: true }].concat(ordered);
    return all.filter(function (descriptor) { return HIDDEN_PROVIDER_IDS.indexOf(descriptor.id) < 0; });
  }

  function descriptorFor(id) {
    return accountDescriptors().find(function (descriptor) { return descriptor.id === id; }) || null;
  }

  function blockedStatus(status) {
    return ['coming_soon', 'blocked_by_provider'].indexOf(String(status || '')) >= 0;
  }

  function descriptorDisabled(descriptor) {
    if (!descriptor || descriptor.google) return false;
    if (externalProvider(descriptor.id)) return false;
    return isComingSoon(descriptor.id) || !registry.get(descriptor.id) || blockedStatus(stateFor(descriptor.id, descriptor).status);
  }

  function connectionCanStart(descriptor) {
    if (!descriptor || descriptorDisabled(descriptor)) return false;
    if (descriptor.google) {
      var google = googleState();
      return !!googleRuntime && google.status !== 'not_configured' && google.status !== 'unavailable';
    }
    var state = stateFor(descriptor.id, descriptor);
    if (state.status === 'unconfigured' || state.status === 'unavailable') return false;
    var capabilities = capabilitiesFor(descriptor.id, descriptor);
    return capabilities.canLogin === true || capabilities.authentication === true;
  }

  function readSelection() {
    try {
      var stored = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      var descriptor = descriptorFor(stored);
      return descriptor && !descriptorDisabled(descriptor) ? stored : PINNED_FIRST_ID;
    } catch (_) { return PINNED_FIRST_ID; }
  }

  function storeSelection(value) {
    try { if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, value); } catch (_) {}
  }

  function make(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = String(text);
    return element;
  }

  function actionButton(action, key, options) {
    options = options || {};
    var button = make('button', options.className || 'mineradio-account-action', t(key));
    button.type = 'button';
    button.setAttribute('data-account-action', action);
    if (options.disabled) button.disabled = true;
    if (options.providerId != null) button.setAttribute('data-account-provider', String(options.providerId));
    if (options.searchProvider != null) button.setAttribute('data-search-provider', String(options.searchProvider));
    if (options.recordId != null) button.setAttribute('data-account-record', String(options.recordId));
    return button;
  }

  function providerInitials(id) {
    return { google: 'G', netease: 'NE', qishui: 'QS', kugou: 'KG', qq: 'QQ', spotify: 'SP', 'apple-music': 'AM' }[id] || 'DM';
  }

  function providerNameKey(descriptor) {
    if (descriptor && descriptor.google) return 'account.providers.google';
    return String(descriptor && descriptor.displayNameKey || ('providers.' + descriptor.id + '.name'));
  }

  function providerDescriptionKey(id) {
    return 'providers.' + id + '.description';
  }

  function statusKey(status) {
    var known = ['unconfigured', 'permission_required', 'permission_denied', 'offline', 'signed_out', 'pending', 'scanned', 'authorizing', 'authenticated', 'expired', 'failed', 'unavailable', 'initializing', 'ready', 'coming_soon', 'blocked_by_provider'];
    return 'providers.status.' + (known.indexOf(String(status || '')) >= 0 ? status : 'unavailable');
  }

  function authorizationLabel(state) {
    var phases = global.MineRadioProviderAuthState && global.MineRadioProviderAuthState.AUTH_PHASES || [];
    return t(phases.indexOf(state.authPhase) >= 0 ? 'account.auth.' + state.authPhase : statusKey(state.status));
  }

  function workflowGraph() {
    return modal && modal.querySelector ? modal.querySelector('#mineradio-account-node-graph') : null;
  }

  function pointerPoint(event, graph) {
    if (!event || !graph || typeof graph.getBoundingClientRect !== 'function') return null;
    var rect = graph.getBoundingClientRect();
    return { x: Number(event.clientX || 0) - rect.left, y: Number(event.clientY || 0) - rect.top };
  }

  function pointerNearHub(event, graph) {
    var target = document.elementFromPoint && document.elementFromPoint(event.clientX, event.clientY);
    if (target && target.closest && (target.closest('[data-login-mr-target="mr"]') || target.closest('[data-login-node="mr"]'))) return true;
    var point = pointerPoint(event, graph);
    var input = graph && graph.querySelector && graph.querySelector('[data-login-mr-target="mr"]');
    var hub = workflowPoint(input, graph, { x: 362, y: 166 });
    if (!point) return false;
    var dx = point.x - hub.x;
    var dy = point.y - hub.y;
    return Math.sqrt(dx * dx + dy * dy) <= 108;
  }

  function handleWorkflowPointerDown(event) {
    var port = event.target && event.target.closest ? event.target.closest('[data-login-provider-output]') : null;
    var graph = workflowGraph();
    if (!port || !graph || !graph.contains(port)) return;
    workflowDrag = { providerId: String(port.getAttribute('data-login-provider-output') || ''), port: port, start: pointerPoint(event, graph) };
    if (!workflowDrag.providerId) { workflowDrag = null; return; }
    graph.classList.add('dragging-line');
    if (typeof graph.setPointerCapture === 'function') {
      try { graph.setPointerCapture(event.pointerId); } catch (_) {}
    }
    renderWorkflowEdges(graph, graph.querySelector('#mineradio-account-workflow-svg'), pointerPoint(event, graph));
    event.preventDefault();
  }

  function handleWorkflowPointerMove(event) {
    var graph = workflowGraph();
    if (!workflowDrag || !graph) return;
    graph.classList.toggle('drop-ready', pointerNearHub(event, graph));
    renderWorkflowEdges(graph, graph.querySelector('#mineradio-account-workflow-svg'), pointerPoint(event, graph));
    event.preventDefault();
  }

  function finishWorkflowPointer(event, cancelled) {
    var graph = workflowGraph();
    if (!workflowDrag || !graph) return;
    var providerId = workflowDrag.providerId;
    var startPoint = workflowDrag.start;
    var nearHub = !cancelled && pointerNearHub(event, graph);
    var endPoint = pointerPoint(event, graph);
    var moved = (startPoint && endPoint) ? Math.sqrt(Math.pow(endPoint.x - startPoint.x, 2) + Math.pow(endPoint.y - startPoint.y, 2)) : 0;
    var isDrag = moved > 24; // distinguish a real drag from a click/tap on the port
    var wasConnected = connectedProviderIds().indexOf(providerId) >= 0;
    workflowDrag = null;
    graph.classList.remove('dragging-line', 'drop-ready');
    if (typeof graph.releasePointerCapture === 'function') {
      try { graph.releasePointerCapture(event.pointerId); } catch (_) {}
    }
    // Drag a connected link away from the hub and release to disconnect (sign out).
    if (!cancelled && wasConnected && isDrag && !nearHub) { disconnectProvider(providerId); return; }
    if (nearHub && !wasConnected) connectProvider(providerId);
    else scheduleWorkflowEdges();
  }

  function signOutOperation(providerId) {
    if (providerId === 'google') return googleRuntime && typeof googleRuntime.signOut === 'function' ? function () { return Promise.resolve(googleRuntime.signOut()).then(function (done) { clearGoogleBackupConsent(); return done; }); } : null;
    var owner = externalProvider(providerId) || (registry.get && registry.get(providerId));
    var fn = owner && (owner.logout || owner.signOut);
    return typeof fn === 'function' ? function () { return fn.call(owner); } : null;
  }
  function canSignOut(providerId) { return !!signOutOperation(providerId); }

  function disconnectProvider(providerId) {
    var signOut = signOutOperation(providerId);
    if (!signOut) { scheduleWorkflowEdges(); return; }
    var descriptor = descriptorFor(providerId);
    drawerOpen = false; pendingProviderId = '';
    Promise.resolve().then(signOut).then(function () {
      if (providerId !== 'google' && typeof global.showToast === 'function' && descriptor) {
        global.showToast(t('account.signedOut', { provider: t(providerNameKey(descriptor)) }));
      }
      render();
    }, function () { render(); });
  }

  function mount() {
    if (entry && modal) return;
    var topRight = document.getElementById('top-right');
    if (!topRight || !document.body) return;
    entry = make('button', 'icon-btn mineradio-account-entry', t('account.open'));
    entry.id = 'mineradio-account-entry';
    entry.type = 'button';
    entry.setAttribute('aria-haspopup', 'dialog');
    entry.setAttribute('aria-controls', 'mineradio-account-modal');
    entry.addEventListener('click', open);
    topRight.appendChild(entry);
    summary = make('div', 'mineradio-account-summary');
    summary.setAttribute('aria-label', t('account.connectedAccounts'));
    topRight.appendChild(summary);
    if (typeof ResizeObserver === 'function') new ResizeObserver(fitSearchArea).observe(topRight);
    if (typeof global.addEventListener === 'function') global.addEventListener('resize', fitSearchArea);

    modal = make('div', 'mineradio-account-modal');
    modal.id = 'mineradio-account-modal';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'mineradio-account-title');
    modal.addEventListener('click', handleClick);
    modal.addEventListener('pointerdown', handleWorkflowPointerDown);
    modal.addEventListener('pointermove', handleWorkflowPointerMove);
    modal.addEventListener('pointerup', function (event) { finishWorkflowPointer(event, false); });
    modal.addEventListener('pointercancel', function (event) { finishWorkflowPointer(event, true); });
    modal.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key === 'Tab' && modal.querySelectorAll) {
        var focusable = Array.from(modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]')).filter(function (element) { return element.getClientRects().length > 0; });
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
      if (event.key === 'Enter' && event.target && event.target.matches('[data-account-search-input]')) {
        event.preventDefault();
        runSearch();
      }
    });
    document.body.appendChild(modal);
    if (typeof global.addEventListener === 'function') global.addEventListener('resize', scheduleWorkflowEdges);
  }

  function appendBrand(header) {
    var brand = make('div', 'mineradio-account-brand');
    brand.appendChild(make('span', 'mineradio-account-logo', 'DM'));
    var copy = make('div');
    copy.appendChild(make('span', 'mineradio-account-wordmark', 'DAILY MUSIC'));
    var title = make('h2', '', t('account.title'));
    title.id = 'mineradio-account-title';
    copy.appendChild(title);
    brand.appendChild(copy);
    header.appendChild(brand);
  }

  function providerCard(descriptor) {
    var id = descriptor.id;
    var state = id === 'google' ? googleState() : stateFor(id, descriptor);
    var disabled = descriptorDisabled(descriptor);
    var connected = connectedProviderIds().indexOf(id) >= 0;
    var button = actionButton('connect-provider', providerNameKey(descriptor), {
      className: 'login-provider-node workflow-node' + (selectedId === id ? ' active' : '') + (connected ? ' connected' : '') + (pendingProviderId === id ? ' pending' : ''),
      providerId: id,
    });
    button.setAttribute('data-login-provider', id);
    button.setAttribute('data-connection-unavailable', disabled ? 'true' : 'false');
    button.setAttribute('aria-expanded', selectedId === id && drawerOpen ? 'true' : 'false');
    button.setAttribute('aria-controls', 'mineradio-account-auth-drawer');
    button.replaceChildren();
    button.appendChild(make('span', 'provider-logo ' + id, providerInitials(id)));
    var copy = make('span', 'login-provider-copy');
    copy.appendChild(make('strong', '', t(providerNameKey(descriptor))));
    copy.appendChild(make('small', '', id === 'google' ? googleNodeStatus(state) : id === 'qishui' && registry.get('qishui') && registry.get('qishui').official ? t(qishuiStatusKey(state)) : t(statusKey(state.status))));
    if (id === 'netease' && state.authenticated && state.account && state.account.displayName) {
      copy.lastChild.textContent = String(state.account.displayName);
      if (state.account.avatarUrl) {
        var avatar = document.createElement('img');
        avatar.src = String(state.account.avatarUrl); avatar.alt = '';
        avatar.style.cssText = 'width:100%;height:100%;border-radius:inherit;object-fit:cover';
        button.firstChild.replaceChildren(avatar);
      }
    }
    if (connected && canSignOut(id)) {
      var logo = button.firstChild;
      logo.classList.add('can-sign-out');
      logo.setAttribute('data-account-action', 'sign-out-provider');
      logo.setAttribute('data-account-provider', id);
      logo.setAttribute('role', 'button');
      logo.setAttribute('tabindex', '0');
      logo.title = t('account.signOutHint');
      logo.setAttribute('aria-label', t('account.signOutHint'));
      logo.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault(); event.stopPropagation();
        disconnectProvider(id);
      });
    }
    button.appendChild(copy);
    if (disabled) button.appendChild(make('span', 'login-provider-state-badge', t('account.comingSoon')));
    else if (id === 'google' && !googleRuntime) button.appendChild(make('span', 'login-provider-state-badge', /^zh/i.test(document.documentElement.lang) ? 'Chrome 扩展' : 'In Chrome'));
    var port = make('span', 'flow-port out');
    port.setAttribute('data-login-provider-output', id);
    port.setAttribute('aria-hidden', 'true');
    button.appendChild(port);
    return button;
  }

  function googleNodeStatus(state) {
    if (!SIMPLE_GOOGLE) return t('account.providers.googleStatus');
    if (state.status === 'not_configured') return t('googleSync.status.not_configured');
    if (!state.signedIn && state.status !== 'signing_in') return t('account.providers.googleBackup');
    if (state.progress && state.progress.total && ['uploading', 'downloading', 'cleaning'].indexOf(state.status) >= 0) {
      return t('googleSync.progress.' + state.status, {
        done: Math.min(state.progress.done + 1, state.progress.total), total: state.progress.total, name: state.progress.name || ''
      });
    }
    if (state.signedIn && (state.status === 'success' || state.status === 'idle') && state.lastSyncAt) {
      return t('googleSync.lastSync', { time: formatLastSync(state.lastSyncAt) });
    }
    return t(googleStatusKey(state.status));
  }

  function googleState() {
    return googleRuntime ? googleRuntime.getState() : { status: 'not_configured', signedIn: false, email: '', lastSyncAt: 0 };
  }

  function connectedProviderIds() {
    return providerOrder.filter(function (id) {
      if (id === 'google') return googleState().signedIn === true;
      var descriptor = descriptorFor(id);
      var state = descriptor && stateFor(id, descriptor);
      return !!(state && state.authenticated);
    });
  }

  // The signed-in pill makes the top-right group wider. In narrow windows, move the
  // centred search bar left (and only if that's not enough, narrow it) so they never overlap.
  function fitSearchArea() {
    if (!document || typeof document.getElementById !== 'function') return;
    var area = document.getElementById('search-area');
    var topRight = document.getElementById('top-right');
    if (!area || !topRight || typeof area.getBoundingClientRect !== 'function' || !area.style) return;
    var stack = document.getElementById('search-stack');
    if (!area || !topRight) return;
    area.style.translate = '';
    if (stack) stack.style.width = '';
    var lefts = Array.prototype.map.call(topRight.children, function (child) {
      return child.hidden || !child.offsetWidth ? Infinity : child.getBoundingClientRect().left;
    });
    var limit = Math.min.apply(Math, lefts.concat([topRight.getBoundingClientRect().left])) - 16;
    var box = area.getBoundingClientRect();
    var overflow = box.right - limit;
    if (!(overflow > 0) || !isFinite(overflow)) return;
    var shift = Math.min(overflow, Math.max(0, box.left - 16));
    if (shift > 0) area.style.translate = (-shift) + 'px 0';
    var remaining = overflow - shift;
    if (remaining > 0 && stack) stack.style.width = Math.max(240, stack.getBoundingClientRect().width - remaining) + 'px';
  }

  function renderConnectedSummary() {
    if (!summary) return;
    summary.replaceChildren();
    summary.setAttribute('aria-label', t('account.connectedAccounts'));
    connectedProviderIds().forEach(function (id) {
      if (hiddenSummaryIds.indexOf(id) >= 0) return;
      var descriptor = descriptorFor(id);
      var state = id === 'google' ? googleState() : stateFor(id, descriptor);
      // Shows which account is signed in; only the Account button opens the account page.
      var pill = make('span', 'mineradio-account-pill');
      pill.setAttribute('data-account-summary-provider', id);
      pill.setAttribute('role', 'status');
      pill.appendChild(make('span', 'provider-logo ' + id, providerInitials(id)));
      pill.appendChild(make('span', '', String(id === 'google' ? state.email || t(providerNameKey(descriptor)) : state.account && state.account.displayName || t(providerNameKey(descriptor)))));
      summary.appendChild(pill);
    });
    summary.hidden = !summary.children.length;
    if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(fitSearchArea);
  }

  function makeSvg(tag, className) {
    var element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (className) element.setAttribute('class', className);
    return element;
  }

  function workflowPoint(element, graph, fallback) {
    if (!element || !graph || typeof element.getBoundingClientRect !== 'function' || typeof graph.getBoundingClientRect !== 'function') return fallback;
    var rect = element.getBoundingClientRect();
    var graphRect = graph.getBoundingClientRect();
    if (!rect || !graphRect || (!rect.width && !rect.height)) return fallback;
    return { x: rect.left + rect.width / 2 - graphRect.left, y: rect.top + rect.height / 2 - graphRect.top };
  }

  function bezierPath(from, to) {
    var gap = Math.abs(to.x - from.x);
    var dx = Math.max(18, Math.min(86, gap * 0.55));
    return 'M ' + from.x.toFixed(1) + ' ' + from.y.toFixed(1)
      + ' C ' + (from.x + dx).toFixed(1) + ' ' + from.y.toFixed(1)
      + ', ' + (to.x - dx).toFixed(1) + ' ' + to.y.toFixed(1)
      + ', ' + to.x.toFixed(1) + ' ' + to.y.toFixed(1);
  }

  function appendWorkflowPath(svg, graph, providerId, className, targetPoint) {
    var providerIndex = providerOrder.indexOf(providerId);
    var output = graph.querySelector && graph.querySelector('[data-login-provider-output="' + providerId + '"]');
    var input = graph.querySelector && graph.querySelector('[data-login-mr-target="mr"]');
    var from = workflowPoint(output, graph, { x: 246, y: 33 + Math.max(0, providerIndex) * 55 });
    var to = targetPoint || workflowPoint(input, graph, { x: 362, y: 166 });
    var path = makeSvg('path', className);
    path.setAttribute('data-login-connection', providerId);
    path.setAttribute('d', bezierPath(from, to));
    svg.appendChild(path);
  }

  function renderWorkflowEdges(graph, svg, temporaryPoint) {
    svg.replaceChildren();
    var connected = connectedProviderIds();
    connected.forEach(function (providerId) {
      appendWorkflowPath(svg, graph, providerId, 'workflow-link active' + (providerId === selectedId ? ' selected' : ''));
    });
    if (pendingProviderId && connected.indexOf(pendingProviderId) < 0) {
      appendWorkflowPath(svg, graph, pendingProviderId, 'workflow-link pending');
    }
    if (workflowDrag && temporaryPoint) appendWorkflowPath(svg, graph, workflowDrag.providerId, 'workflow-link temp', temporaryPoint);
  }

  function scheduleWorkflowEdges() {
    if (!modal || !openState) return;
    var run = function () {
      var graph = modal.querySelector && modal.querySelector('#mineradio-account-node-graph');
      var svg = modal.querySelector && modal.querySelector('#mineradio-account-workflow-svg');
      if (graph && svg) renderWorkflowEdges(graph, svg);
    };
    if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(run);
    else run();
  }

  function appendNodeGraph(panel) {
    var graph = make('div', 'login-node-graph');
    graph.id = 'mineradio-account-node-graph';
    graph.setAttribute('data-provider', selectedId);
    var svg = makeSvg('svg', 'workflow-link-layer login-link-layer');
    svg.id = 'mineradio-account-workflow-svg';
    svg.setAttribute('aria-hidden', 'true');
    graph.appendChild(svg);
    var providers = make('div', 'login-platform-tabs login-node-providers');
    providers.id = 'mineradio-account-platform-tabs';
    providerOrder.forEach(function (id) {
      var descriptor = descriptorFor(id);
      if (descriptor) providers.appendChild(providerCard(descriptor));
    });
    graph.appendChild(providers);
    var hub = make('div', 'login-node-hub workflow-node');
    hub.setAttribute('data-login-node', 'mr');
    var input = make('span', 'flow-port in');
    input.setAttribute('data-login-mr-target', 'mr');
    input.setAttribute('aria-hidden', 'true');
    hub.appendChild(input);
    hub.appendChild(make('span', 'login-node-orb', 'DM'));
    var hubCopy = make('div', 'login-node-copy');
    hubCopy.appendChild(make('b', '', 'DM'));
    var connected = connectedProviderIds();
    if (SIMPLE_GOOGLE) {
      var google = googleState();
      var hubStatus = google.signedIn ? (google.email || t('account.workflow.connected', { count: 1 }))
        : google.status === 'signing_in' || pendingProviderId ? t('googleSync.status.signing_in')
        : google.status === 'not_configured' ? t('googleSync.status.not_configured')
        : t('account.workflow.waitingGoogle');
      hubCopy.appendChild(make('small', google.signedIn ? 'login-node-email' : '', hubStatus));
      hub.appendChild(hubCopy);
      if (google.signedIn) {
        var hubActions = make('div', 'login-hub-actions');
        hubActions.appendChild(actionButton('google-sync-now', 'googleSync.syncNow', { className: 'login-hub-action primary', disabled: ['reading', 'merging', 'applying', 'writing', 'checking_music', 'uploading', 'downloading', 'cleaning', 'signing_out'].indexOf(google.status) >= 0 }));
        hubActions.appendChild(actionButton('google-sign-out', 'googleSync.signOut', { className: 'login-hub-action' }));
        hub.appendChild(hubActions);
      }
      if (google.status === 'quota_full' || google.status === 'error' || google.status === 'offline') {
        hub.appendChild(make('p', 'login-hub-notice', t(google.status === 'quota_full' ? 'googleSync.quotaFull' : googleStatusKey(google.status))));
      }
      graph.appendChild(hub);
      panel.appendChild(graph);
      renderWorkflowEdges(graph, svg);
      return;
    }
    hubCopy.appendChild(make('small', '', t(connected.length ? 'account.workflow.connected' : (pendingProviderId ? 'account.workflow.pending' : 'account.workflow.waiting'), { count: connected.length })));
    hub.appendChild(hubCopy);
    var modes = make('div', 'login-mode-nodes');
    var official = make('div', 'login-mode-node active workflow-node');
    official.setAttribute('data-login-mode', 'official');
    official.appendChild(make('span', 'provider-logo', 'ID'));
    var officialCopy = make('span');
    officialCopy.appendChild(make('b', '', t('account.workflow.officialTitle')));
    officialCopy.appendChild(make('small', '', t('account.workflow.officialBody')));
    official.appendChild(officialCopy);
    modes.appendChild(official);
    var local = make('div', 'login-mode-node workflow-node safe');
    local.setAttribute('data-login-mode', 'local');
    local.appendChild(make('span', 'provider-logo', '♪'));
    var localCopy = make('span');
    localCopy.appendChild(make('b', '', t('account.workflow.localTitle')));
    localCopy.appendChild(make('small', '', t('account.workflow.localBody')));
    local.appendChild(localCopy);
    modes.appendChild(local);
    hub.appendChild(modes);
    graph.appendChild(hub);
    panel.appendChild(graph);
    renderWorkflowEdges(graph, svg);
  }

  function googleStatusKey(status) {
    var supported = ['idle', 'signed_out', 'not_configured', 'signing_in', 'signing_out', 'reading', 'merging', 'applying', 'writing', 'success', 'offline', 'error',
      'checking_music', 'uploading', 'downloading', 'cleaning', 'quota_full'];
    return 'googleSync.status.' + (supported.indexOf(status) >= 0 ? status : 'error');
  }

  function formatLastSync(timestamp) {
    if (!timestamp) return t('googleSync.neverSynced');
    try { return new Intl.DateTimeFormat(api.getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp)); }
    catch (_) { return new Date(timestamp).toLocaleString(); }
  }

  function renderGoogle(detail) {
    var state = googleState();
    detail.appendChild(make('div', 'mineradio-account-detail-kicker', t('account.google.kicker')));
    detail.appendChild(make('h3', '', t('account.google.title')));
    detail.appendChild(make('p', 'mineradio-account-detail-copy', t('account.google.description')));
    var localCard = make('section', 'mineradio-account-google-card');
    localCard.appendChild(make('span', 'mineradio-account-google-mark', 'G'));
    var accountCopy = make('div', 'mineradio-account-google-copy');
    accountCopy.appendChild(make('strong', '', t('account.google.localTitle')));
    accountCopy.appendChild(make('span', '', t(googleStatusKey(state.status))));
    if (state.email) accountCopy.appendChild(make('span', 'mineradio-account-email', state.email));
    localCard.appendChild(accountCopy);
    detail.appendChild(localCard);
    if (state.status === 'not_configured') { detail.appendChild(make('p', 'mineradio-account-notice', t('googleSync.notConfigured'))); return; }
    if (!state.signedIn) {
      detail.appendChild(make('p', 'mineradio-account-notice', t('googleSync.signInExplanation')));
      detail.appendChild(actionButton('google-sign-in', 'account.google.signIn', { className: 'mineradio-account-action primary wide' }));
    } else {
      var actions = make('div', 'mineradio-account-actions');
      actions.appendChild(actionButton('google-sync-now', 'googleSync.syncNow', { className: 'mineradio-account-action primary' }));
      actions.appendChild(actionButton('google-sign-out', 'googleSync.signOut'));
      detail.appendChild(actions);
      if (!hasGoogleBackupConsent()) detail.appendChild(make('p', 'mineradio-account-notice', t('googleConsent.paused')));
    }
    if (state.progress && state.progress.total) {
      detail.appendChild(make('p', 'mineradio-account-sync-progress', t('googleSync.progress.' + state.status, {
        done: Math.min(state.progress.done + 1, state.progress.total), total: state.progress.total, name: state.progress.name || ''
      })));
    }
    if (state.summary) {
      detail.appendChild(make('p', 'mineradio-account-sync-summary', t('googleSync.summary', { songs: state.summary.songs })));
      if (state.summary.pending) detail.appendChild(make('p', 'mineradio-account-notice', t('googleSync.pendingFolder', { count: state.summary.pending })));
      if (state.summary.failed) detail.appendChild(make('p', 'mineradio-account-notice', t('googleSync.someFailed', { count: state.summary.failed })));
    }
    if (state.status === 'quota_full') detail.appendChild(make('p', 'mineradio-account-notice', t('googleSync.quotaFull')));
    detail.appendChild(make('p', 'mineradio-account-last-sync', t('googleSync.lastSync', { time: formatLastSync(state.lastSyncAt) })));
    var privacy = make('section', 'mineradio-account-privacy');
    privacy.appendChild(make('strong', '', t('googleSync.privacyTitle')));
    privacy.appendChild(make('p', '', t('googleSync.syncedDisclosure')));
    privacy.appendChild(make('p', '', t('googleSync.excludedDisclosure')));
    detail.appendChild(privacy);
  }

  function renderProviderAccount(container, providerId, state, capabilities) {
    if (!state.authenticated) return;
    var account = make('section', 'mineradio-provider-account');
    account.appendChild(make('h3', '', t('providers.profile')));
    if (state.account && state.account.avatarUrl) {
      var avatar = document.createElement('img');
      avatar.src = String(state.account.avatarUrl);
      avatar.alt = '';
      account.appendChild(avatar);
    }
    account.appendChild(make('strong', '', state.account && state.account.displayName ? String(state.account.displayName) : t('providers.authorizationConnected')));
    if (capabilities.canLogin || capabilities.authentication) {
      account.appendChild(actionButton(providerId + '-logout', 'providers.signOut', { providerId: providerId }));
    }
    container.appendChild(account);
  }

  function renderProviderAuthorization(container, providerId, state, capabilities) {
    if (blockedStatus(state.status)) {
      container.appendChild(make('p', 'mineradio-account-notice', t(statusKey(state.status))));
      return;
    }
    if (state.status === 'unconfigured') {
      container.appendChild(make('p', 'mineradio-account-notice', t(providerId === 'netease' ? 'providers.gatewayUnconfigured' : providerId === 'spotify' ? 'providers.spotify.notConfigured' : statusKey(state.status))));
      return;
    }
    if (state.status === 'unavailable') {
      container.appendChild(make('p', 'mineradio-account-notice', t(providerId === 'netease' ? 'providers.authorizationUnavailable' : providerId === 'spotify' ? 'providers.spotify.authorizationUnavailable' : statusKey(state.status))));
      return;
    }
    if (state.status === 'authorizing') {
      container.appendChild(make('p', 'mineradio-account-notice', authorizationLabel(state)));
      return;
    }
    if ((state.status === 'pending' || state.status === 'scanned') && state.qrImageDataUrl) {
      var qr = document.createElement('img');
      qr.className = 'mineradio-provider-qr';
      qr.src = String(state.qrImageDataUrl);
      qr.alt = t('providers.qrAlt');
      container.appendChild(qr);
      container.appendChild(make('p', 'mineradio-account-notice', t('providers.scanQr')));
      container.appendChild(make('p', 'mineradio-account-notice', t(state.status === 'scanned' ? 'providers.authorizationScanned' : 'providers.authorizationWaiting')));
      container.lastChild.classList.add('mineradio-sign-in-status');
      if (state.loginUrl) {
        var loginLink = document.createElement('a');
        loginLink.className = 'mineradio-account-login-link';
        loginLink.href = String(state.loginUrl);
        loginLink.target = '_blank'; loginLink.rel = 'noopener noreferrer';
        loginLink.textContent = t('providers.openLoginLink');
        container.appendChild(loginLink);
      }
      var qrActions = make('div', 'mineradio-account-actions');
      qrActions.appendChild(actionButton(providerId + '-login', 'account.refreshQr', { providerId: providerId }));
      qrActions.appendChild(actionButton(providerId + '-cancel-login', 'common.cancel', { providerId: providerId }));
      container.appendChild(qrActions);
      return;
    }
    if (state.authenticated) return;
    if (!(capabilities.canLogin || capabilities.authentication)) {
      container.appendChild(make('p', 'mineradio-account-notice', t(statusKey(state.status))));
      return;
    }
    if (state.status === 'expired') container.appendChild(make('p', 'mineradio-account-notice', t('providers.authorizationExpired')));
    else if (state.status === 'failed') container.appendChild(make('p', 'mineradio-account-notice', state.errorNote || t('providers.authorizationFailed')));
    else if (state.status === 'offline') container.appendChild(make('p', 'mineradio-account-notice', t('providers.error')));
    if (state.signIn !== 'qr') container.appendChild(make('p', 'mineradio-account-notice', t(providerId === 'spotify' ? 'providers.spotify.permissionDisclosure' : 'providers.permissionDisclosure')));
    container.appendChild(actionButton(providerId + '-login', state.status === 'expired' || state.status === 'failed' ? 'providers.retry' : (providerId === 'netease' ? 'providers.signIn' : providerId === 'spotify' ? 'providers.spotify.connect' : 'providers.connect'), { className: 'mineradio-account-action primary', providerId: providerId }));
  }

  function searchableProviderIds() {
    return registryDescriptors().filter(function (descriptor) {
      var providerId = String(descriptor.id || '');
      if (!providerId || !registry.get(providerId) || typeof registry.supports !== 'function' || !registry.supports(providerId, 'search')) return false;
      var state = stateFor(providerId, descriptor);
      return providerId === 'local' || (!blockedStatus(state.status) && state.status !== 'unconfigured' && state.status !== 'unavailable');
    }).map(function (descriptor) { return descriptor.id; }).sort(function (left, right) {
      if (left === 'local') return -1;
      if (right === 'local') return 1;
      return 0;
    });
  }

  function renderSearchControls(container) {
    var providerIds = searchableProviderIds();
    if (!providerIds.length) return;
    if (providerIds.indexOf(searchProviderId) < 0 && searchProviderId !== 'all') searchProviderId = 'all';
    var tabs = make('div', 'mineradio-provider-search-tabs');
    ['all'].concat(providerIds).forEach(function (providerId) {
      var key = providerId === 'all' ? 'providers.searchAll' : 'providers.' + providerId + '.name';
      var tab = actionButton('provider-search-tab', key, { className: 'mineradio-provider-search-tab', searchProvider: providerId });
      if (providerId === searchProviderId) tab.classList.add('selected');
      tabs.appendChild(tab);
    });
    container.appendChild(tabs);
    var search = make('div', 'mineradio-provider-search');
    var input = document.createElement('input');
    input.type = 'search';
    input.setAttribute('data-account-search-input', '');
    input.placeholder = t('providers.searchPlaceholder');
    input.setAttribute('aria-label', t('providers.searchTitle'));
    search.appendChild(input);
    search.appendChild(actionButton('provider-search', 'providers.searchAction'));
    container.appendChild(search);
  }

  function renderProviderDiscovery(container, providerId, state, capabilities) {
    if (state.authenticated) {
      var controls = make('div', 'mineradio-provider-discovery-actions');
      if (capabilities.canLoadPlaylists || capabilities.playlists) controls.appendChild(actionButton(providerId + '-playlists', 'providers.playlists', { providerId: providerId }));
      if (capabilities.canLoadLikedSongs || capabilities.likedSongs) controls.appendChild(actionButton(providerId + '-liked', 'providers.liked', { providerId: providerId }));
      if (controls.children.length) container.appendChild(controls);
    }
    renderSearchControls(container);
  }

  function renderTrack(track, index, capabilities) {
    var row = make('article', 'mineradio-provider-result');
    var recordId = 'track-' + index;
    recordMap.set(recordId, track);
    if (track.artworkUrl || track.cover) {
      var artwork = document.createElement('img');
      artwork.src = String(track.artworkUrl || track.cover);
      artwork.alt = '';
      row.appendChild(artwork);
    }
    var copy = make('div', 'mineradio-provider-result-copy');
    copy.appendChild(make('strong', '', String(track.name || '')));
    copy.appendChild(make('span', '', String(track.artist || '')));
    if (track.album) copy.appendChild(make('span', '', String(track.album || '')));
    row.appendChild(copy);
    var actions = make('div', 'mineradio-provider-result-actions');
    // A Qishui song without an authorized stream keeps its details but can't be queued or played.
    var blockedQishui = track.providerId === 'qishui' && track.playable !== true;
    actions.appendChild(actionButton('provider-add-queue', 'providers.addQueue', { recordId: recordId, providerId: track.providerId, disabled: blockedQishui }));
    actions.appendChild(actionButton('provider-play-track', 'providers.play', { recordId: recordId, providerId: track.providerId, disabled: blockedQishui || !(capabilities.canResolvePlayback || capabilities.playback) }));
    row.appendChild(actions);
    if (blockedQishui && track.playbackLimitation) row.appendChild(make('span', 'mineradio-qishui-limit', t('providers.qishui.limit.' + (['PROTECTED_STREAM', 'NO_STREAM', 'PLAYBACK_NOT_AUTHORIZED'].indexOf(track.playbackLimitation) >= 0 ? track.playbackLimitation : 'PLAYBACK_NOT_AUTHORIZED'))));
    return row;
  }

  function renderPlaylist(playlist, index) {
    var recordId = 'playlist-' + index;
    var button = actionButton('provider-open-playlist', 'providers.playlists', { className: 'mineradio-provider-playlist', recordId: recordId, providerId: playlist.providerId });
    recordMap.set(recordId, playlist);
    button.replaceChildren();
    button.appendChild(make('strong', '', String(playlist.name || '')));
    if (playlist.description) button.appendChild(make('span', '', String(playlist.description || '')));
    return button;
  }

  function renderResultItems(container, items, kind, capabilities, prefix) {
    items.forEach(function (item, index) {
      container.appendChild(kind === 'playlists' ? renderPlaylist(item, prefix + '-' + index) : renderTrack(item, prefix + '-' + index, capabilities));
    });
  }

  function renderResults(container, state) {
    var results = make('section', 'mineradio-provider-results');
    if (view.titleKey) results.appendChild(make('h3', '', t(view.titleKey)));
    if (view.loading) results.appendChild(make('p', '', t('providers.loading')));
    else if (view.error) results.appendChild(make('p', 'mineradio-provider-error', t('providers.error')));
    else if (view.sections.length) {
      view.sections.forEach(function (section, sectionIndex) {
        var group = make('section', 'mineradio-provider-result-section');
        group.appendChild(make('h4', '', t('providers.' + section.providerId + '.name')));
        if (section.error) group.appendChild(make('p', 'mineradio-provider-error', t('providers.partialFailure')));
        else renderResultItems(group, section.items || [], section.kind === 'playlist' ? 'playlists' : 'tracks', typeof registry.getCapabilities === 'function' ? registry.getCapabilities(section.providerId) : {}, 'section-' + sectionIndex);
        results.appendChild(group);
      });
    } else if (!view.items.length && view.kind) results.appendChild(make('p', '', t('providers.empty')));
    else renderResultItems(results, view.items, view.kind, state.capabilities || {}, 'view');
    if (view.items.length && view.kind !== 'playlists' && state.providerId !== 'qishui' && !(state.capabilities && (state.capabilities.canResolvePlayback || state.capabilities.playback))) {
      results.appendChild(make('p', 'mineradio-account-notice', t(state.providerId === 'spotify' ? 'providers.spotify.playbackUnavailable' : 'providers.playbackUnavailable')));
    }
    container.appendChild(results);
  }

  function renderMusicProvider(detail, descriptor) {
    var providerId = descriptor.id;
    var state = stateFor(providerId, descriptor);
    var capabilities = capabilitiesFor(providerId, descriptor);
    state = Object.assign({}, state, { providerId: providerId, capabilities: capabilities });
    detail.appendChild(make('div', 'mineradio-account-detail-kicker', t('account.netease.kicker')));
    detail.appendChild(make('h3', '', t(providerNameKey(descriptor))));
    detail.appendChild(make('p', 'mineradio-account-detail-copy', t(providerDescriptionKey(providerId))));
    var authorization = make('section', 'mineradio-account-authorization');
    renderProviderAccount(authorization, providerId, state, capabilities);
    renderProviderAuthorization(authorization, providerId, state, capabilities);
    renderProviderDiscovery(authorization, providerId, state, capabilities);
    renderResults(authorization, state);
    detail.appendChild(authorization);
  }

  // Qishui Music through Daily Music's official gateway: brand, real status, sign-in only
  // when Qishui offers it, official picks, and the actual playback limitation.
  function qishuiStatusKey(state) {
    if (state.authenticated) return 'providers.qishui.status.signedIn';
    if (state.status === 'ready') return 'providers.qishui.status.ready';
    if (state.status === 'unconfigured') return 'providers.qishui.status.notConnected';
    if (state.status === 'initializing') return 'providers.status.initializing';
    if (state.status === 'unavailable') return 'providers.qishui.status.unavailable';
    if (state.status === 'offline') return 'providers.qishui.status.offline';
    if (state.status === 'pending' || state.status === 'scanned' || state.status === 'authorizing') return 'providers.qishui.status.signingIn';
    return 'providers.qishui.status.notSignedIn';
  }

  function qishuiExplanationKey(state) {
    if (state.status === 'unconfigured') return 'providers.qishui.notConnectedBody';
    if (state.status === 'unavailable' && state.errorCode === 'SCOPE_NOT_GRANTED') return 'providers.qishui.permissionPending';
    if (state.status === 'unavailable') return 'providers.qishui.unavailableBody';
    if (state.status === 'offline') return 'providers.qishui.offlineBody';
    return '';
  }

  function renderQishui(detail, descriptor) {
    var providerId = 'qishui';
    var state = Object.assign({}, stateFor(providerId, descriptor), { providerId: providerId });
    var capabilities = capabilitiesFor(providerId, descriptor);
    state.capabilities = capabilities;
    detail.appendChild(make('div', 'mineradio-account-detail-kicker', t('providers.qishui.kicker')));
    var card = make('section', 'mineradio-account-google-card mineradio-qishui-card');
    card.appendChild(make('span', 'provider-logo qishui mineradio-account-google-mark', 'QS'));
    var copy = make('div', 'mineradio-account-google-copy');
    copy.appendChild(make('strong', '', t('providers.qishui.name')));
    var pill = make('span', 'mineradio-qishui-status', t(qishuiStatusKey(state)));
    pill.setAttribute('data-tone', state.authenticated || state.status === 'ready' ? 'ok' : (state.status === 'unconfigured' || state.status === 'unavailable' || state.status === 'offline') ? 'warn' : 'neutral');
    copy.appendChild(pill);
    if (state.authenticated && state.account && state.account.displayName) copy.appendChild(make('span', 'mineradio-account-email', String(state.account.displayName)));
    card.appendChild(copy);
    detail.appendChild(card);
    detail.appendChild(make('p', 'mineradio-account-detail-copy', t('providers.qishui.description')));
    var explanation = qishuiExplanationKey(state);
    if (explanation) detail.appendChild(make('p', 'mineradio-account-notice', t(explanation)));

    var authorization = make('section', 'mineradio-account-authorization');
    if (state.authenticated) renderProviderAccount(authorization, providerId, state, capabilities);
    else if (state.loginAvailable) renderProviderAuthorization(authorization, providerId, state, capabilities);
    else if (state.status === 'ready') authorization.appendChild(make('p', 'mineradio-account-notice', t('providers.qishui.loginUnavailable')));
    if (capabilities.recommendations && (state.status === 'ready' || state.authenticated)) {
      var actions = make('div', 'mineradio-account-actions');
      actions.appendChild(actionButton('qishui-picks', 'providers.qishui.loadPicks', { className: 'mineradio-account-action primary', providerId: providerId }));
      authorization.appendChild(actions);
      if (!capabilities.playback) authorization.appendChild(make('p', 'mineradio-account-notice', t('providers.qishui.playbackLimited')));
    }
    renderResults(authorization, state);
    detail.appendChild(authorization);
  }

  function renderNetease(detail) {
    var descriptor = descriptorFor('netease');
    var provider = registry.get && registry.get('netease');
    var st = provider && provider.getState ? provider.getState() : null;
    // This panel exists ONLY to log in (scan the QR). When already connected,
    // render nothing here — the node graph already shows the connected state.
    if (st && (st.authenticated === true || st.status === 'connected')) { return; }
    // Account panel: show connection status + login/logout (QR when pending) only.
    // No song search here — searching happens in the main search bar.
    if (!descriptor) return;
    var providerId = 'netease';
    var mpState = Object.assign({}, stateFor(providerId, descriptor), { providerId: providerId });
    var mpCaps = capabilitiesFor(providerId, descriptor);
    mpState.capabilities = mpCaps;
    var mpAuth = make('section', 'mineradio-account-authorization');
    renderProviderAccount(mpAuth, providerId, mpState, mpCaps);
    renderProviderAuthorization(mpAuth, providerId, mpState, mpCaps);
    // While signing in, the QR code sits beside the text so everything fits without scrolling.
    var qr = mpAuth.querySelector('.mineradio-provider-qr');
    detail.classList.add('is-sign-in');
    if (qr) { detail.classList.add('has-qr'); detail.appendChild(qr); }
    var copy = make('div', 'mineradio-sign-in-copy');
    copy.appendChild(make('h3', '', t(providerNameKey(descriptor))));
    copy.appendChild(make('p', 'mineradio-account-detail-copy', st && st.signInNote || t(providerDescriptionKey(providerId))));
    copy.appendChild(mpAuth);
    detail.appendChild(copy);
  }

  function appendAuthDrawer(panel) {
    var drawer = make('section', 'login-auth-drawer' + (drawerOpen ? ' show' : ''));
    drawer.id = 'mineradio-account-auth-drawer';
    drawer.hidden = !drawerOpen;
    drawer.setAttribute('aria-live', 'polite');
    if (!drawerOpen) {
      panel.appendChild(drawer);
      return;
    }
    var descriptor = descriptorFor(selectedId);
    var detail = make('div', 'login-auth-body mineradio-account-detail');
    if (!descriptor) { if (HIDDEN_PROVIDER_IDS.indexOf('google') < 0) renderGoogle(detail); }
    else if (descriptor.google) renderGoogle(detail);
    else if (descriptor.id === 'netease' && typeof (registry.get('netease') || {}).saveCredentials === 'function') renderNetease(detail);
    else if (descriptor.id === 'qishui' && registry.get('qishui') && registry.get('qishui').official) renderQishui(detail, descriptor);
    else renderMusicProvider(detail, descriptor);
    drawer.appendChild(detail);
    panel.appendChild(drawer);
  }

  // The Mac/no-drawer layout has no auth drawer, so a provider that needs the user to
  // act (NetEase official: enter developer credentials, then scan the QR) has nowhere to
  // show its login UI. When such a provider is selected, render its detail below the graph.
  function appendNoDrawerDetail(panel) {
    var descriptor = descriptorFor(selectedId);
    if (!descriptor || descriptor.google) return;
    var provider = registry.get(selectedId);
    if (!provider) return;
    var isNetease = descriptor.id === "netease" && typeof provider.saveCredentials === "function";
    var isQishuiOfficial = descriptor.id === "qishui" && provider.official;
    if (!isNetease && !isQishuiOfficial) return;
    // Only show the detail panel while a login is needed (credentials / QR). Once connected,
    // the node graph already shows “connected” — no panel.
    if (isNetease) {
      var neState = provider.getState ? provider.getState() : null;
      if (neState && (neState.authenticated || neState.status === "connected")) return;
    }
    var drawer = make("section", "login-auth-drawer show mineradio-account-nodrawer-detail");
    drawer.id = "mineradio-account-auth-drawer";
    drawer.setAttribute("aria-live", "polite");
    var detail = make("div", "login-auth-body mineradio-account-detail");
    if (isNetease) renderNetease(detail);
    else renderQishui(detail, descriptor);
    drawer.appendChild(detail);
    panel.appendChild(drawer);
  }

  function render() {
    mount();
    if (!modal) return null;
    entry.textContent = t('account.open');
    entry.setAttribute('aria-label', t('account.open'));
    renderConnectedSummary();
    modal.hidden = !openState;
    if (!openState) return modal;
    // The NetEase panel exists only for signing in: close it once the account is confirmed.
    if (drawerOpen && selectedId === 'netease' && stateFor('netease').authenticated) { drawerOpen = false; pendingProviderId = ''; }
    var focused = document.activeElement;
    var focusAttributes = ['data-account-action', 'data-account-provider', 'data-search-provider', 'data-account-record'];
    var focusState = focused && modal.contains(focused) ? {
      search: focused.hasAttribute && focused.hasAttribute('data-account-search-input'),
      attributes: focusAttributes.map(function (name) { return focused.getAttribute(name); }),
      selectionStart: focused.selectionStart,
      selectionEnd: focused.selectionEnd
    } : null;
    var oldSearch = modal.querySelector('[data-account-search-input]');
    var queryDraft = oldSearch ? oldSearch.value : null;
    var scrollTop = modal.scrollTop;
    var oldPanel = modal.querySelector('.mineradio-account-panel');
    var panelScrollTop = oldPanel ? oldPanel.scrollTop : 0;
    var hadQr = !!(oldPanel && oldPanel.querySelector('.mineradio-provider-qr'));
    recordMap.clear();
    modal.replaceChildren();
    var panel = make('section', 'mineradio-account-panel');
    var header = make('header', 'mineradio-account-header');
    appendBrand(header);
    header.appendChild(actionButton('close', 'common.close', { className: 'mineradio-account-close' }));
    panel.appendChild(header);
    var workflowIntro = make('div', 'login-workflow-intro');
    workflowIntro.appendChild(make('strong', '', t(SIMPLE_GOOGLE ? 'account.workflow.titleGoogle' : 'account.workflow.title')));
    workflowIntro.appendChild(make('span', '', t(SIMPLE_GOOGLE ? 'account.workflow.instructionsGoogle' : 'account.workflow.instructions')));
    panel.appendChild(workflowIntro);
    if (SIMPLE_GOOGLE) panel.classList.add('simple-google');
    appendNodeGraph(panel);
    if (!NO_DRAWER) appendAuthDrawer(panel);
    else appendNoDrawerDetail(panel);
    var footer = make('footer', 'mineradio-account-footer' + (comingSoonNotice ? ' is-notice' : ''), t(comingSoonNotice ? noticeKey : 'account.footer'));
    if (comingSoonNotice) footer.setAttribute('role', 'status');
    panel.appendChild(footer);
    modal.appendChild(panel);
    var newSearch = modal.querySelector('[data-account-search-input]');
    if (newSearch && queryDraft !== null) newSearch.value = queryDraft;
    if (focusState && modal.querySelectorAll) {
      var target = focusState.search ? newSearch : Array.from(modal.querySelectorAll('[data-account-action]')).find(function (element) {
        return focusAttributes.every(function (name, index) { return element.getAttribute(name) === focusState.attributes[index]; });
      });
      if (!target || target.disabled) target = modal.querySelector('[data-account-action="close"]');
      if (target) {
        target.focus({ preventScroll: true });
        if (focusState.search && typeof target.setSelectionRange === 'function' && typeof focusState.selectionStart === 'number') {
          target.setSelectionRange(focusState.selectionStart, focusState.selectionEnd);
        }
      }
    }
    modal.scrollTop = scrollTop;
    panel.scrollTop = panelScrollTop;
    // A new QR code comes into view by itself, and stays there when its status changes.
    var qrCode = panel.querySelector && panel.querySelector('.mineradio-provider-qr');
    if (qrCode && !hadQr && qrCode.scrollIntoView) qrCode.scrollIntoView({ block: 'center' });
    scheduleWorkflowEdges();
    return modal;
  }

  function initializeGoogle() {
    if (!googleRuntime) return Promise.resolve(false);
    if (!googleInitializePromise) googleInitializePromise = Promise.resolve(googleRuntime.initialize()).catch(function () { return null; });
    return googleInitializePromise.then(function () { render(); return true; });
  }

  function open(preferredId) {
    var preferred = typeof preferredId === 'string' ? descriptorFor(preferredId) : null;
    openState = true;
    if (preferred && !preferred.google && descriptorDisabled(preferred)) {
      drawerOpen = false;
      pendingProviderId = '';
    } else if (preferred) {
      activateProvider(preferredId, true);
    } else {
      drawerOpen = false;
      pendingProviderId = '';
    }
    render();
    initializeGoogle();
    var closeButton = modal && modal.querySelector('[data-account-action="close"]');
    if (closeButton) closeButton.focus();
  }

  function close() {
    openState = false;
    drawerOpen = false;
    pendingProviderId = '';
    workflowDrag = null;
    if (modal) modal.hidden = true;
    if (entry) entry.focus();
  }

  function activateProvider(providerId, showDrawer) {
    var descriptor = descriptorFor(providerId);
    if (!descriptor) return Promise.resolve(false);
    if (selectedId !== providerId) {
      var previous = registry.get(selectedId);
      var previousState = previous && previous.getState && previous.getState();
      if (previousState && !previousState.authenticated && ['pending', 'scanned', 'authorizing'].indexOf(previousState.status) >= 0 && typeof previous.cancelLogin === 'function') previous.cancelLogin();
    }
    selectedId = providerId;
    viewGeneration += 1;
    storeSelection(providerId);
    view = emptyView();
    if (showDrawer) {
      drawerOpen = true;
      pendingProviderId = connectedProviderIds().indexOf(providerId) >= 0 || !connectionCanStart(descriptor) ? '' : providerId;
    }
    if (providerUnsubscribe) providerUnsubscribe();
    providerUnsubscribe = null;
    var provider = registry.get(providerId);
    if (provider && typeof registry.subscribe !== 'function' && typeof provider.subscribe === 'function') providerUnsubscribe = provider.subscribe(render);
    render();
    if (providerId === 'google') return initializeGoogle().then(function () { return true; });
    if (!provider || descriptorDisabled(descriptor)) return Promise.resolve(true);
    var operation = typeof registry.selectView === 'function' ? registry.selectView(providerId) : provider.initialize();
    return Promise.resolve(operation).then(function () { render(); return true; }).catch(function () { render(); return false; });
  }

  // Services that aren't ready yet don't open a panel; the footer says so instead.
  var comingSoonNotice = false;
  var comingSoonNoticeTimer = null;
  var noticeKey = 'account.stillWorking';
  function showComingSoonNotice(key) {
    noticeKey = key || 'account.stillWorking';
    comingSoonNotice = true;
    drawerOpen = false;
    pendingProviderId = '';
    render();
    if (typeof global.setTimeout !== 'function') return;
    if (comingSoonNoticeTimer && typeof global.clearTimeout === 'function') global.clearTimeout(comingSoonNoticeTimer);
    comingSoonNoticeTimer = global.setTimeout(function () {
      comingSoonNotice = false;
      comingSoonNoticeTimer = null;
      if (openState) render();
    }, noticeKey === 'account.stillWorking' ? 4000 : 7000);
  }

  function connectProvider(providerId) {
    var external = externalProvider(providerId);
    if (external) {
      close();
      return Promise.resolve(external.open()).then(function () { return true; }, function () { return false; });
    }
    if (SIMPLE_GOOGLE && String(providerId || '') === 'google') return connectGoogleDirectly();
    var descriptor = descriptorFor(String(providerId || ''));
    if (descriptor && !descriptor.google && descriptorDisabled(descriptor)) {
      showComingSoonNotice(descriptor.id === 'spotify' ? 'account.spotifyComingSoon' : '');
      return Promise.resolve(false);
    }
    // Without the section below the dots, a service that can't connect explains why in the footer.
    if (NO_DRAWER && descriptor && !descriptor.google) {
      var noticeState = stateFor(descriptor.id, descriptor);
      var explanation = descriptor.id === 'qishui' ? qishuiExplanationKey(noticeState) : '';
      if (explanation || !connectionCanStart(descriptor)) {
        showComingSoonNotice(explanation || 'account.stillWorking');
        return Promise.resolve(false);
      }
    }
    // NetEase: the detail panel is only for scanning the QR to log in. If already
    // connected, select the node without opening a panel.
    if (descriptor && descriptor.id === 'netease') {
      var neProv = registry.get && registry.get('netease');
      var neState = neProv && neProv.getState ? neProv.getState() : null;
      if (neState && (neState.authenticated === true || neState.status === 'connected')) {
        drawerOpen = false;
        return activateProvider('netease', false);
      }
      // QR sign-in needs nothing typed first, so Connect goes straight to the QR code.
      if (neState && neState.signIn === 'qr' && ['pending', 'scanned'].indexOf(neState.status) < 0) {
        return activateProvider('netease', true).then(function () { return neProv.login(); }).then(function () { return true; }, function () { return false; });
      }
    }
    return activateProvider(String(providerId || ''), true);
  }

  // Simple panel: connecting the dots signs in to Google straight away.
  function connectGoogleDirectly() {
    selectedId = 'google';
    if (!googleRuntime) return Promise.resolve(false);
    return initializeGoogle().then(function () {
      var google = googleState();
      if (google.signedIn && !hasGoogleBackupConsent()) return resumeGoogleBackup();
      if (google.signedIn || !connectionCanStart({ id: 'google', google: true }) || pendingProviderId) { render(); return google.signedIn === true; }
      return askGoogleBackupConsent().then(function (agreed) {
        if (!agreed) { render(); return false; }
        pendingProviderId = 'google';
        render();
        return Promise.resolve(googleRuntime.signIn()).catch(function () { return null; }).then(function () {
          pendingProviderId = '';
          render();
          return googleState().signedIn === true;
        });
      });
    });
  }

  // Signed in with an earlier version: backup stays paused until the person agrees.
  function resumeGoogleBackup() {
    return askGoogleBackupConsent().then(function (agreed) {
      if (agreed) googleRuntime.requestSync('consent', 0);
      render();
      return agreed;
    });
  }

  function selectProvider(providerId) {
    return connectProvider(providerId);
  }

  var viewGeneration = 0;
  function viewOwner() {
    var state = stateFor(selectedId, descriptorFor(selectedId)) || {};
    return [selectedId, state.authAttemptId || '', state.authenticated === true, state.account && state.account.id || ''].join('|');
  }

  function withView(kind, titleKey, operation) {
    var request = ++viewGeneration;
    var owner = viewOwner();
    view = { kind: kind, items: [], sections: [], titleKey: titleKey, loading: true, error: '' };
    render();
    return Promise.resolve().then(operation).then(function (result) {
      if (request !== viewGeneration || owner !== viewOwner()) return null;
      view = {
        kind: kind,
        items: result && (result.items || result.tracks) || [],
        sections: result && result.sections || [],
        titleKey: titleKey,
        loading: false,
        error: '',
      };
      render();
      return result;
    }).catch(function (error) {
      if (request !== viewGeneration || owner !== viewOwner()) return null;
      view = { kind: kind, items: [], sections: [], titleKey: titleKey, loading: false, error: String(error && error.code || 'ERROR') };
      render();
      return null;
    });
  }

  function runSearch() {
    var input = modal && modal.querySelector('[data-account-search-input]');
    var query = String(input && input.value || '').trim();
    if (!query || !global.MineRadioProviderIntegration || typeof global.MineRadioProviderIntegration.search !== 'function') return;
    return withView('tracks', 'providers.searchTitle', function () {
      return global.MineRadioProviderIntegration.search(query, { providerId: searchProviderId });
    });
  }

  async function runGoogleAction(action, target) {
    if (!googleRuntime) return;
    target.disabled = true;
    try {
      if (action === 'google-sign-in') { if (await askGoogleBackupConsent()) await googleRuntime.signIn(); }
      else if (action === 'google-sync-now') { if (await askGoogleBackupConsent()) await googleRuntime.syncNow(); }
      else if (action === 'google-sign-out') { await googleRuntime.signOut(); clearGoogleBackupConsent(); }
    } catch (_) {}
    render();
  }

  function providerForAction(button) {
    var providerId = String(button.getAttribute('data-account-provider') || selectedId || '');
    return { providerId: providerId, provider: registry.get(providerId) };
  }

  function handleClick(event) {
    var button = event.target && event.target.closest ? event.target.closest('[data-account-action]') : null;
    if (!button || !modal.contains(button)) return;
    var action = button.getAttribute('data-account-action');
    if (action === 'close') return close();
    if (action === 'sign-out-provider') return disconnectProvider(String(button.getAttribute('data-account-provider') || ''));
    if (action === 'connect-provider' || action === 'select-provider') return connectProvider(String(button.getAttribute('data-account-provider') || ''));
    if (action.indexOf('google-') === 0) return runGoogleAction(action, button);
    if (action === 'provider-search-tab') {
      searchProviderId = String(button.getAttribute('data-search-provider') || 'all');
      render();
      return;
    }
    if (action === 'provider-search') return runSearch();
    if (action === 'qishui-picks') {
      var qishui = registry.get('qishui');
      if (!qishui || typeof qishui.getRecommendations !== 'function') return;
      withView('tracks', 'providers.qishui.picksTitle', function () { return qishui.getRecommendations({ count: 20 }); });
      return;
    }
    var scoped = providerForAction(button);
    var providerId = scoped.providerId;
    var provider = scoped.provider;
    if (!provider) return;
    var capabilities = capabilitiesFor(providerId, descriptorFor(providerId));
    if (action === providerId + '-cancel-login' && typeof provider.cancelLogin === 'function' && !stateFor(providerId).authenticated) {
      // Cancel also puts the sign-in panel away.
      drawerOpen = false;
      pendingProviderId = '';
      provider.cancelLogin();
      render();
      return;
    }
    if (action === providerId + '-login' && (capabilities.canLogin || capabilities.authentication)) { provider.login({ locale: api.getLocale() }).then(render).catch(render); return; }
    if (action === providerId + '-logout' && (capabilities.canLogin || capabilities.authentication) && typeof provider.logout === 'function') {
      provider.logout().then(function () {
        if (global.MineRadioProviderIntegration) global.MineRadioProviderIntegration.clearProviderView(providerId);
        render();
      }).catch(render);
      return;
    }
    if (action === providerId + '-playlists') {
      withView('playlists', 'providers.playlists', function () {
        return global.MineRadioProviderIntegration.loadLibrary(providerId).then(function (result) { return { items: result.playlists }; });
      });
      return;
    }
    if (action === providerId + '-liked') { withView('tracks', 'providers.liked', function () { return provider.getLikedSongs(); }); return; }
    var record = recordMap.get(button.getAttribute('data-account-record'));
    if (!record) return;
    if (action === 'provider-open-playlist') { withView('tracks', 'providers.playlists', function () { return global.MineRadioProviderIntegration.openPlaylist(record); }); return; }
    if (action === 'provider-add-queue' && global.MineRadioProviderIntegration) global.MineRadioProviderIntegration.addToQueue([record]);
    if (action === 'provider-play-track') {
      if (!(capabilities.canResolvePlayback || capabilities.playback)) {
        if (typeof global.showToast === 'function') global.showToast(t(providerId === 'spotify' ? 'providers.spotify.playbackUnavailable' : 'providers.playbackUnavailable'));
        return;
      }
      if (global.MineRadioProviderIntegration) global.MineRadioProviderIntegration.playTrack(record);
    }
  }

  var publicApi = Object.freeze({
    open: open,
    close: close,
    render: render,
    connectProvider: connectProvider,
    selectProvider: selectProvider,
    moveProvider: moveProvider,
    setSummaryVisible: setSummaryVisible,
    getAccountDescriptors: function () { return Object.freeze(accountDescriptors().slice()); },
    getPrimaryProviderIds: function () { return Object.freeze(PRIMARY_PRESENTATION_ORDER.slice()); },
    getSearchProviderIds: function () { return Object.freeze(['all'].concat(searchableProviderIds())); },
    getState: function () { return Object.freeze({
      open: openState,
      drawerOpen: drawerOpen,
      selectedProvider: selectedId,
      providerOrder: Object.freeze(providerOrder.slice()),
      hiddenSummaryProviders: Object.freeze(hiddenSummaryIds.slice()),
      pendingProvider: pendingProviderId,
      connectedProviders: Object.freeze(connectedProviderIds().slice()),
      searchProvider: searchProviderId,
      view: view.kind,
    }); },
  });
  global.MineRadioAccountUI = publicApi;
  global.MineRadioProviderUI = publicApi;
  if (typeof registry.subscribe === 'function') registry.subscribe(render);

  if (typeof registerMineRadioLocaleRenderer === 'function') {
    registerMineRadioLocaleRenderer('account-ui', function () {
      render();
    });
  }
  // Google sync runs in the background from startup, not only while this panel is open.
  function startGoogleAutoSync() {
    if (!googleRuntime) return;
    if (typeof googleRuntime.subscribe === 'function') googleRuntime.subscribe(function () { if (openState) render(); });
    initializeGoogle().then(function () {
      if (typeof googleRuntime.startAutoSync === 'function') googleRuntime.startAutoSync();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mount(); activateProvider(selectedId, false); startGoogleAutoSync(); }, { once: true });
  else { mount(); activateProvider(selectedId, false); startGoogleAutoSync(); }
})(window);
