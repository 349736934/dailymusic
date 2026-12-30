'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function completeProvider(id, initialize, state = {}) {
  return {
    id,
    initialize,
    async search() { return []; },
    async getLibrary() { return { count: 0, tracks: [] }; },
    async getPlaylists() { return []; },
    async getTrack() { return null; },
    async play(track) { return track; },
    async getArtwork() { return ''; },
    getCapabilities() { return {}; },
    getState() { return { ...state }; },
  };
}

function harness() {
  const window = { __MINERADIO_LOCAL_EDITION__: true };
  const context = vm.createContext({
    clearTimeout,
    console,
    Error,
    Map,
    Object,
    Promise,
    Set,
    String,
    setTimeout,
    window,
  });
  vm.runInContext(read('chrome-extension-src/providers/models.js'), context);
  vm.runInContext(read('chrome-extension-src/providers/music-provider.js'), context);
  return { registry: window.MineRadioMusicProviders, window };
}

test('Local initializes before independent remote providers and remains the default', async () => {
  const { registry } = harness();
  const calls = [];
  registry.register(completeProvider('local', async () => {
    calls.push('local:start');
    await new Promise((resolve) => setTimeout(resolve, 5));
    calls.push('local:end');
  }, { status: 'ready', hasLocalLibrary: true }));
  registry.register(completeProvider('netease', async () => { calls.push('netease:start'); }, { status: 'signed_out' }));
  registry.register(completeProvider('qishui', async () => { calls.push('qishui:start'); }, { status: 'coming_soon' }));

  await registry.initializeAll({ timeoutMs: 100 });

  assert.deepEqual(calls.slice(0, 2), ['local:start', 'local:end']);
  assert.equal(calls.includes('netease:start'), true);
  assert.equal(calls.includes('qishui:start'), true);
  assert.equal(registry.getDefaultLibraryProviderId(), 'local');
  assert.equal(registry.getActive().id, 'local');
  assert.equal(registry.getState().defaultLibraryProviderId, 'local');
  assert.deepEqual(Array.from(registry.getState().availableProviderIds), ['local', 'netease', 'qishui']);
});

test('remote rejection and timeout are isolated from global readiness', async () => {
  const { registry } = harness();
  registry.register(completeProvider('local', async () => {}, { status: 'ready', hasLocalLibrary: true }));
  registry.register(completeProvider('broken', async () => { throw Object.assign(new Error('upstream secret detail'), { code: 'PROVIDER_UNAVAILABLE' }); }));
  registry.register(completeProvider('hanging', () => new Promise(() => {})));

  const result = await registry.initializeAll({ timeoutMs: 10 });

  assert.equal(result.defaultLibraryProviderId, 'local');
  assert.equal(registry.getInitializationState('local').status, 'ready');
  assert.equal(registry.getInitializationState('broken').status, 'failed');
  assert.equal(registry.getInitializationState('broken').error.code, 'PROVIDER_UNAVAILABLE');
  assert.doesNotMatch(registry.getInitializationState('broken').error.message, /secret/i);
  assert.equal(registry.getInitializationState('hanging').status, 'failed');
  assert.equal(registry.getInitializationState('hanging').error.code, 'NETWORK_TIMEOUT');
  assert.equal(registry.getActive().id, 'local');
});

test('selecting a remote view never replaces Local or mutates player state', async () => {
  const { registry, window } = harness();
  window.playQueue = [{ id: 'local:one' }];
  window.currentIdx = 0;
  window.audio = { currentTime: 37, paused: false };
  window.fx = { preset: 8, intensity: 1.4 };
  const before = JSON.stringify({ queue: window.playQueue, currentIdx: window.currentIdx, audio: window.audio, fx: window.fx });
  registry.register(completeProvider('local', async () => {}, { status: 'ready', hasLocalLibrary: true }));
  registry.register(completeProvider('netease', async () => {}, { status: 'signed_out' }));
  await registry.initializeAll();

  await registry.selectView('netease');

  assert.equal(registry.getSelectedProviderId(), 'netease');
  assert.equal(registry.getActive().id, 'local');
  assert.equal(registry.getState().activeMusicProvider, 'local');
  assert.equal(JSON.stringify({ queue: window.playQueue, currentIdx: window.currentIdx, audio: window.audio, fx: window.fx }), before);
});

test('registry subscriptions can unsubscribe and provider state stays isolated', async () => {
  const { registry } = harness();
  const events = [];
  const localState = { status: 'ready', hasLocalLibrary: true };
  const remoteState = { status: 'authenticated', authenticated: true };
  const remote = completeProvider('netease', async () => {}, remoteState);
  remote.logout = async () => { remoteState.status = 'signed_out'; remoteState.authenticated = false; };
  registry.register(completeProvider('local', async () => {}, localState));
  registry.register(remote);
  const unsubscribe = registry.subscribe((event) => events.push(event.type));
  await registry.initializeAll();
  await registry.selectView('netease');
  const count = events.length;
  unsubscribe();
  await remote.logout();
  await registry.refreshState('netease');

  assert.equal(events.length, count);
  assert.equal(registry.getProviderState('netease').authenticated, false);
  assert.equal(registry.getProviderState('local').hasLocalLibrary, true);
});

test('compatibility activation and ready APIs continue to return Local', async () => {
  const { registry } = harness();
  registry.register(completeProvider('local', async () => {}, { status: 'ready', hasLocalLibrary: true }));
  const activated = await registry.activate('local');
  const ready = await registry.ready();

  assert.equal(activated.id, 'local');
  assert.equal(ready.id, 'local');
  assert.equal(registry.getActive().id, 'local');
  assert.deepEqual(Array.from(registry.list()), ['local']);
});

test('unsupported recommendation methods reject through the registered capability boundary', async () => {
  const { registry } = harness();
  registry.register(completeProvider('qishui', async () => {}, { status: 'ready' }));
  const provider = registry.get('qishui');

  await assert.rejects(provider.getRecommendations(), (error) => {
    assert.equal(error.code, 'CAPABILITY_UNAVAILABLE');
    assert.equal(error.providerId, 'qishui');
    assert.equal(error.capability, 'recommendations');
    return true;
  });
  await assert.rejects(provider.getRelatedTracks({ id: 'qishui:one' }), (error) => {
    assert.equal(error.code, 'CAPABILITY_UNAVAILABLE');
    assert.equal(error.providerId, 'qishui');
    assert.equal(error.capability, 'relatedTracks');
    return true;
  });
});

test('registry relays provider authentication changes without selecting or activating it', async () => {
  const { registry } = harness();
  const state = { status: 'signed_out', authenticated: false };
  let emit;
  const remote = completeProvider('netease', async () => {}, state);
  remote.subscribe = (listener) => { emit = listener; return () => {}; };
  registry.register(completeProvider('local', async () => {}, { status: 'ready' }));
  registry.register(remote);
  await registry.initializeAll();
  const events = [];
  const unsubscribe = registry.subscribe((event) => events.push(event));

  assert.equal(typeof emit, 'function', 'registry must own the provider state subscription');
  state.status = 'authenticated';
  state.authenticated = true;
  emit({ ...state });
  assert.equal(events.length, 1);
  assert.equal(events[0].providerId, 'netease');
  assert.equal(events[0].state.authenticated, true);
  assert.equal(registry.getActive().id, 'local');
  assert.equal(registry.getSelectedProviderId(), 'local');

  unsubscribe();
  state.authenticated = false;
  emit({ ...state });
  assert.equal(events.length, 1);
  assert.equal(registry.getProviderState('netease').authenticated, false);
});

test('unsupported album and artist loads identify their own capability', async () => {
  const { registry } = harness();
  registry.register(completeProvider('qishui', async () => {}));
  for (const [method, capability] of [['getAlbum', 'albumMetadata'], ['getArtist', 'artistMetadata']]) {
    await assert.rejects(registry.get('qishui')[method]({ id: 'qishui:42' }), (error) => {
      assert.equal(error.code, 'CAPABILITY_UNAVAILABLE');
      assert.equal(error.capability, capability);
      return true;
    });
  }
});
