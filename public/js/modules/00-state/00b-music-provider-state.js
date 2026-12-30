'use strict';

function isLocalEdition() {
  return !!(window && window.__MINERADIO_LOCAL_EDITION__);
}

function mineRadioMusicProviderState() {
  var registry = window && window.MineRadioMusicProviders;
  if (!registry || typeof registry.getState !== 'function') return null;
  try { return registry.getState(); } catch (_) { return null; }
}

function activeMusicProviderId() {
  var state = mineRadioMusicProviderState();
  return state ? String(state.activeMusicProvider || '') : '';
}

function activeMusicProviderCapabilities() {
  var registry = window && window.MineRadioMusicProviders;
  var id = activeMusicProviderId();
  if (!registry || !id || typeof registry.getCapabilities !== 'function') return null;
  try { return registry.getCapabilities(id); } catch (_) { return null; }
}

function musicProviderSupports(capability, providerId) {
  var registry = window && window.MineRadioMusicProviders;
  var id = String(providerId || activeMusicProviderId() || '');
  if (!registry || !id || typeof registry.supports !== 'function') return false;
  try { return registry.supports(id, capability); } catch (_) { return false; }
}

function prepareProviderQueueTrack(song, options) {
  var integration = window && window.MineRadioProviderIntegration;
  if (!integration || typeof integration.prepareQueueTrack !== 'function') {
    if (isLocalEdition() && song && (song.providerId || song.provider || song.source || 'local') !== 'local') return Promise.resolve(null);
    return Promise.resolve(song);
  }
  return Promise.resolve(integration.prepareQueueTrack(song, options || {}));
}

function hasLocalLibrary() {
  if (!isLocalEdition()) return false;
  var state = mineRadioMusicProviderState();
  if (state && state.hasLocalLibrary != null) return !!state.hasLocalLibrary;
  return Array.isArray(persistentLocalLibraryTracks);
}

function hasLocalTracks() {
  if (!isLocalEdition()) return false;
  var state = mineRadioMusicProviderState();
  if (state && state.hasLocalTracks) return true;
  return Array.isArray(persistentLocalLibraryTracks) && persistentLocalLibraryTracks.length > 0;
}

function hasPlayableMusicSource() {
  if (isLocalEdition()) return hasLocalTracks();
  return typeof hasAnyPlatformLogin === 'function' ? hasAnyPlatformLogin() : false;
}

window.isLocalEdition = isLocalEdition;
window.activeMusicProviderId = activeMusicProviderId;
window.activeMusicProviderCapabilities = activeMusicProviderCapabilities;
window.musicProviderSupports = musicProviderSupports;
window.prepareProviderQueueTrack = prepareProviderQueueTrack;
window.hasLocalLibrary = hasLocalLibrary;
window.hasLocalTracks = hasLocalTracks;
window.hasPlayableMusicSource = hasPlayableMusicSource;
