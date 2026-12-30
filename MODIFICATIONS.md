# What Daily Music changed

Base: [MineRadio](https://github.com/XxHuberrr/Mineradio) commit `89c0d230c3f1f792e5d9639781ebbf724c4efbfe` (1 August 2026, just after v2.1.0). Daily Music's changes were made from 21 August to 30 December 2026.

`chrome-extension-src/CHANGELOG.md` lists the changes by version. `docs/upstream-diff/public.patch` is the full difference in `public/`.

## Added

- `chrome-extension-src/`: everything Chrome-specific.
- `scripts/` (Chrome build, packaging and QA), `website/`, `netease-gateway/`, `spotify-gateway/` and the tests for the extension.
- `public/assets/requiem-skull-points.bin`
- `public/js/modules/00-state/00a-i18n-bridge.js`
- `public/js/modules/00-state/00b-music-provider-state.js`
- `public/js/motion.js`
- `public/music-tempo-worker.js`
- `public/pulse-grid-preset.js`
- `public/sound-terrain-preset.js`

## Taken out of `public/`

Replaced by original work in 1.6.2, except where noted. See `THIRD_PARTY_LICENSES.md`.

- `public/assets/skull-decimation-points.bin`
- `public/sonic-topography-preset.js`
- `public/sonic-workshop-preset.js`
- `public/vendor/gsap.min.js`
- `public/vendor/sonic-workshop/assets/index-Bhwp8mwk.css`
- `public/vendor/sonic-workshop/assets/index-Z-j1MQ-r.js`
- `public/vendor/sonic-workshop/mineradio-bridge.html`
- `public/vendor/sonic-workshop/preview.gif`
- `public/vendor/sonic-workshop/project.json`

## Changed from MineRadio

- `public/css/index.css`
- `public/index.html`
- `public/js/index-loader.js`
- `public/js/modules/00-state/00-core-stores.js`
- `public/js/modules/00-state/02-preferences-ui-modes.js`
- `public/js/modules/00-state/08-desktop-render-power.js`
- `public/js/modules/01-scene/00-renderer-quality.js`
- `public/js/modules/01-scene/01-orbit-free-camera.js`
- `public/js/modules/02-visual/00-pointer-cover-particles.js`
- `public/js/modules/02-visual/01-float-skull-backcover.js`
- `public/js/modules/02-visual/06-custom-background-colorlab.js`
- `public/js/modules/02-visual/07-lyrics-palette-text-utils.js`
- `public/js/modules/02-visual/15-ripples-cover-depth.js`
- `public/js/modules/03-beat/00-tempo-worker-cache-prefetch.js`
- `public/js/modules/03-beat/03-local-beat-cache-modal.js`
- `public/js/modules/03-beat/05-cover-loading-crop.js`
- `public/js/modules/03-beat/06-sonic-audio-monitor.js`
- `public/js/modules/04-shelf/01-manager-core.js`
- `public/js/modules/04-shelf/03-content-list-manager.js`
- `public/js/modules/05-playback/00-api-quality-output.js`
- `public/js/modules/05-playback/01-cover-custom-map.js`
- `public/js/modules/05-playback/02-listen-stats.js`
- `public/js/modules/05-playback/03-home-discover-weather.js`
- `public/js/modules/05-playback/03a-home-dashboard.js`
- `public/js/modules/05-playback/04-home-empty-wallpaper.js`
- `public/js/modules/05-playback/06-track-detail-lyrics-actions.js`
- `public/js/modules/05-playback/07-search.js`
- `public/js/modules/05-playback/08-audio-graph-controls.js`
- `public/js/modules/05-playback/09-queue-snapshot-autoplay.js`
- `public/js/modules/05-playback/10-queue-actions.js`
- `public/js/modules/05-playback/11-provider-fallback.js`
- `public/js/modules/05-playback/13-playback-start-audio.js`
- `public/js/modules/05-playback/14-player-controls.js`
- `public/js/modules/05-playback/15-control-glass-animations.js`
- `public/js/modules/05-playback/18-cuefield-automix-integration.js`
- `public/js/modules/06-lyrics/00-lyrics-fetch-parse.js`
- `public/js/modules/06-lyrics/01-playlist-panel-shell.js`
- `public/js/modules/06-lyrics/02-playlist-detail.js`
- `public/js/modules/06-lyrics/05-upload-dragdrop.js`
- `public/js/modules/06-lyrics/06-lyric-timing-offset.js`
- `public/js/modules/07-fx/00-preset-archive-data.js`
- `public/js/modules/07-fx/02-accent-background-controls.js`
- `public/js/modules/07-fx/04-preset-grid-uniforms.js`
- `public/js/modules/07-fx/05-fx-panel-performance.js`
- `public/js/modules/07-fx/06-hotkeys.js`
- `public/js/modules/07-fx/07-bindings-shelf-immersive.js`
- `public/js/modules/07-fx/09-console-workspace.js`
- `public/js/modules/08-account/00-update-preview.js`
- `public/js/modules/08-account/01-login-modal-utils.js`
- `public/js/modules/08-account/03-login-modal-flows.js`
- `public/js/modules/08-account/04-user-modal-logout.js`
- `public/js/modules/08-account/05-startup-login-guide.js`
- `public/js/modules/09-idle-toast-libraries.js`
- `public/js/modules/10-shell/00-gesture-control.js`
- `public/js/modules/10-shell/02-peek-panels-upload.js`
- `public/js/modules/10-shell/03-splash.js`
- `public/js/modules/10-shell/05-startup-bindings.js`
- `public/js/modules/11-main-loop.js`
- `public/js/preload-mode.js`
- `package.json` and `package-lock.json`: only what the extension needs. The remaining versions are unchanged.

## About this source tree

Versions 1.5.3 to 1.6.1 were partly edited in the built extension. On 29 December 2026 those edits were moved back into the source modules. Building that source gave 117 of the 118 files of the 1.6.1 package byte for byte; the other, `local-only-adapter.js`, was an unused copy two lines behind the code that runs. Version 1.6.2 was written entirely in this source tree.

## Removed

MineRadio's desktop app, local server and music-service clients are not part of the extension. See `README.md`.
