# MineRadio Local Chrome Port — 1.5.2 Audit

## 1.5.2 Account center

- One permanent Account entry replaces the separate Music Services and Google
  Sync entries in the Chrome edition. The bilingual two-column modal renders
  localized interface text directly and a locale rerender does not touch audio,
  queue, lyrics/captions, visual selection, or customization state.
- Google uses the existing Chrome Identity and Drive appData runtime; NetEase
  uses the existing registered provider and official gateway boundary. The
  gateway now pins `@music163/ncm-cli` 0.1.7 and enables only its verified QR
  authentication commands. Vercel restores bounded encrypted state from a
  private Blob between isolated invocations. Qishui,
  Kugou, and QQ Music are disabled presentation-only Coming Soon cards and make
  no network requests.

## 1.5.0 Hybrid Integration additions

- IndexedDB v5 adds `lyrics`, `tombstones`, `syncMeta`, and `syncBackups` while
  preserving the existing library. Delete commits track removal, playlist
  cleanup, caption/lyric cleanup, and a stable-fingerprint tombstone in one
  transaction. Folder scans filter tombstones; explicit re-import clears only
  the matching tombstone. No device file deletion API is called.
- Import returns `importedTrackIds` and merges by stable ID. The UI selects the
  first successful explicit import and starts it at 0:00 without resetting the
  queue to index zero. Hydration and folder reconnection pass `autoplay:false`.
- Google Sync is optional and uses Chrome Identity plus Drive appDataFolder,
  with only `drive.appdata`, typed same-extension operations, one bounded JSON
  document, deterministic merge, and local backup-before-apply. Audio files are
  never uploaded or synced. The schema excludes artwork, lyrics, captions,
  generated caption data, handles/paths, custom media, tokens, and credentials.
- The lyric resolver preserves valid timed sources, authorizes provider lookup,
  validates metadata, and applies plain-lyric alignment only above tested
  confidence thresholds. WebGPU caption failure retries once on bundled WASM.
- The complete i18n inventory covers all Chrome-reachable first-party sources.
  Runtime QA opens all six Visual Console pages. It does not translate titles,
  artists, albums, filenames, playlist names, lyrics, or custom preset names.
- All nine original visuals, complete browser-compatible customization, and the
  User FX Archive remain upstream implementations. NetEase's official hosted
  gateway architecture remains intact. Qishui remains zero-network/Coming Soon.

## Preserved architecture

The Chrome build keeps the original MineRadio HTML, CSS, ordered renderer
modules, Three.js/GSAP stage, lyrics system, audio graph, queue, playlists,
camera modes, and nine visual presets. The build concatenates the shared
renderer modules in their original order because they intentionally share
global declarations. Desktop behavior remains unchanged.

Chrome-specific file access, IndexedDB persistence, local playlists, network
blocking, disclosure UI, transcription, and Electron compatibility behavior
live in `chrome-extension-src/`. The `chrome-extension/` directory is generated.

## Local automatic captions

When a selected local track has no usable timed sidecar or synchronized
embedded lyric, MineRadio can generate timed captions on-device. The package
contains a revision-pinned quantized multilingual Whisper model, Transformers.js,
and ONNX Runtime Web assets. Remote model loading is disabled. WebGPU is tried
first and WebAssembly is the fallback.

Audio is not uploaded. A temporary 16 kHz mono PCM copy is created in memory
for inference; raw PCM is not persisted. Progressive and final caption segments
are displayed through the existing lyric path, and final results are stored in
IndexedDB. Automatic captions may be inaccurate.

## Security and privacy controls

- Manifest V3 with no mandatory permissions or host permissions
- At most one exact HTTPS gateway origin as an optional host permission in a
  configured NetEase build; the default local-only build has none
- Self-hosted executable code and model assets only
- CSP-safe scripts with no `eval` or dynamic `Function`
- Provider network requests restricted to typed service-worker operations
- Bilingual informed-consent disclosure before the first file import
- User-selected content retained only in the user's Chrome profile
- No local MineRadio account, analytics, advertising, or tracking

## 1.5.2 official-provider boundary

- Local Music remains the active startup provider and never waits for the
  gateway. Gateway DNS, credentials, authentication, or API failure cannot
  block local playback, captions, playlists, languages, or visuals.
- Provider-qualified normalized tracks, playlists, accounts, queue records,
  lyrics, artwork, and playback preflight preserve local IDs and prevent ID
  collisions between Local and optional services.
- NetEase production capabilities default false. Authentication becomes true
  only with complete server credentials, the pinned CLI, an allowed runtime,
  and either a contained persistent directory or a private Vercel Blob
  connection. Every discovery and playback capability remains false.
- Qishui is a bilingual Coming Soon card with every capability false and no
  network code or host permission.
- The extension contains no developer private key, direct NetEase service URL,
  private endpoint, cookie extraction, client impersonation, membership bypass,
  or generic proxy.

## 1.5.2 hosted gateway

- The isolated `netease-gateway/` core exposes only fixed MineRadio operations
  and a safe `{ "status": "ok" }` health response.
- Exact extension-origin validation, sealed short-lived sessions, Secure/
  HttpOnly/SameSite cookies, CSRF checks, input bounds, rate limits, deadlines,
  bounded read retries, deduplication, and recursive redaction are tested.
- `NETEASE_APP_ID`, `NETEASE_PRIVATE_KEY`, `ALLOWED_EXTENSION_ORIGINS`, and
  `SESSION_SECRET` are server-only deployment settings. `NETEASE_CLI_RUNTIME`
  selects `persistent` or `vercel-blob`; Vercel also requires its managed
  private Blob connection. The private key and CLI state are never sent to the
  browser or placed in either archive.
- The runner uses no shell, accepts fixed operations only, bounds execution and
  output, and discards configuration output. The QR transport accepts one
  official HTTPS URL and returns only a locally encoded data image.
- The gateway has no user-history database, analytics, advertising, or open
  proxy. Local music remains local; only an explicit optional NetEase action
  traverses the configured HTTPS gateway.

## Automated verification

`npm run build:chrome` verifies the manifest version/CSP, all nine stable visual
preset IDs, English and Mandarin model metadata, model file sizes and SHA-256
hashes, required visual assets, and all packaged JavaScript/HTML for CSP safety.

`npm run test:chrome` covers the caption core, cache compatibility, audio
downmix/resampling, cancellation, language-token detection, progressive lyric
integration, visual presets, required assets, disclosure copy, and deterministic
release documents.

`npm run test:chrome:runtime` launches the generated unpacked extension in real
Chromium. It imports and plays project-owned English and Mandarin WAV fixtures,
accepts the first-use disclosure, switches through all nine presets while the
actual local track continues playing, observes progressive and final captions,
verifies language detection and playback progress, repeats the request to prove
the IndexedDB cache is used, and fails on external network requests or browser
console errors.

## 1.3.0 Phase 1 visual/customization audit

- The original nine preset implementations and numeric `fx.preset` values are
  unchanged. Stable semantic preset IDs remain the audit and QA boundary.
- The Chrome visual-control contract verifies 34 browser-compatible controls
  spanning the core renderer, lyric placement, both Sonic systems, shelf, and
  camera behavior.
- The User FX Archive retains its 206 unique persisted/shareable keys and its
  save/load/rename/delete, MR2 short-code, JSON import/export, drag/drop, and
  local-storage workflows. Duplicate shadow implementations were removed.
- Shared desktop markup is preserved. Native-only updater, Wallpaper Engine,
  desktop lyrics/wallpaper mode, close-to-tray, memory, and cache-directory
  controls are marked and hidden only when `data-mineradio-edition="local"` is
  active.
- `npm run build:chrome` now rejects missing visual controls, native-only
  markers, User FX keys, the read-only runtime QA report, or required assets in
  generated output.

## 1.3.0 Phase 2 localization foundation

- One immutable en-US/zh-CN dictionary pair powers the Chrome edition. Keysets
  must match exactly in source and generated output.
- Fresh profiles map a primary `zh-*` browser locale to zh-CN and all other
  locales to en-US. Manual selection persists under
  `mineradio-language-v1`.
- `MineRadioI18n` translates only explicit `data-i18n*` attributes and registered
  narrow renderers. It contains no MutationObserver, reload, navigation, or
  player-state path.
- Shared UI code calls the desktop-safe `mineRadioT()` bridge. When the Chrome
  runtime is absent, the exact existing Chinese fallback is returned.
- Manifest name, description, action, and command metadata resolve through
  complete Chrome `en` and `zh_CN` message bundles. Permissions and host
  permissions remain absent.
- Generated HTML is checked for en-US dictionary → zh-CN dictionary → i18n core
  → Chrome local adapter → shared runtime order.

## 1.3.0 Phase 3 complete interface localization

- Static MineRadio-owned copy is marked with central `data-i18n`,
  `data-i18n-title`, `data-i18n-placeholder`, and `data-i18n-aria-label`
  attributes. Dynamic copy is translated where each card, list, dialog, toast,
  caption status, preset grid, or archive surface is rendered.
- All nine stable preset IDs have bilingual names and descriptions, but retain
  their original numeric indices and rendering code. Locale changes rebuild
  only the preset cards and User FX Archive text; they do not call `setPreset`
  or mutate customization state.
- The language selector calls only the central runtime and is available without
  restarting the extension. State-invariant tests prove en-US → zh-CN → en-US
  preserves audio element/context identity, playback position and volume,
  queue, track, captions, lyrics, selected visual, and full FX state.
- Translation coverage tests enforce exact dictionary parity and reject dynamic
  user payloads as translation keys. User song/artist/album names, filenames,
  playlist/custom preset names, metadata, lyrics, and captions remain unchanged.
- The first-import disclosure is rendered once in the selected language and
  retains the existing local processing, Chrome-profile storage, caption
  accuracy, and no-upload guarantees.

## 1.3.0 Phase 4 local MusicProvider boundary

- The generated extension loads a validated provider registry, then the browser
  storage platform, then exactly one `LocalMusicProvider`, before the shared
  MineRadio runtime. Its public contract covers initialization, search,
  library/playlists, track resolution, playback resolution, and artwork.
- Provider state explicitly reports `activeMusicProvider: 'local'`, local
  edition status, library/track readiness, `authenticated: false`, and
  `requiresAuthentication: false`. No login object is faked and the existing
  account functions continue to mean real service authentication only.
- Shared content-readiness branches use fallback-safe helpers. Chrome can show
  its imported tracks, local playlists, Home surfaces, and shelf without an
  account; desktop MineRadio continues to use its real provider-login state.
- Production provider source contains no NetEase, Qishui, Spotify, OAuth,
  remote endpoint, or login implementation. The manifest still requests zero
  permissions and zero host permissions.
- Build validation requires both provider modules, exact ordering, all contract
  methods, the browser `getTrack()` path, shared helpers, and the absence of the
  old always-logged-in adapter override.

## 1.3.0 Phase 5 Chrome UX and persistence

- The permanent Chrome Visuals entry remains visible in Simple and DIY modes,
  while only explicitly marked Electron/Windows controls are hidden.
- The existing persistence formats retain locale, numeric preset, full visual
  customization, lyric layout, volume, local library/playlists/captions, and
  User FX entries across a fresh page runtime in the same Chrome profile.
- The packaged default User FX archive is preserved; user-created entries are
  additive and remain backward compatible with the existing archive schema.

## 1.3.0 Phase 6 real Chromium acceptance

- `scripts/qa-chrome-1.3.js` imports a supplied local audio file through the
  real consent UI, creates a local playlist, starts playback, and clicks all
  nine real preset cards forward and backward with non-zero analyser data.
- The same run changes core, color/background, lyric, Sonic Topography, Sonic
  Workshop, camera, and shelf controls; performs User FX save/apply/export/
  import/rename/delete; and switches English -> 中文 -> English live.
- A same-profile page restart verifies language, preset/customization, volume,
  library, playlist, caption cache, and User FX persistence. Three additional
  preset cycles verify stable AudioContext, canvas, listener, object URL, and
  specialized animation ownership.
- The evidence report records Chromium version and audio size/SHA-256 only; it
  omits user filenames, titles, artists, albums, playlist names, preset names,
  and lyrics. External requests and console errors must both remain zero.

## Platform limitations

- Chrome/platform codecs determine which recognized audio containers decode.
- Automatic speech recognition can mishear singing, accents, overlapping voices,
  noise, or very quiet vocals.
- File/directory handle restoration varies by Chrome and operating system;
  Reconnect Library is the supported recovery path.
- Very large fallback file blobs and caption caches are subject to Chrome
  profile storage quotas.
- Desktop-only OS windows, Wallpaper Engine discovery, Electron updater/window
  controls, and remote provider logins are intentionally unavailable.

## Release commands

1. `npm ci`
2. `npm run test:chrome`
3. `npm run test:chrome:runtime`
4. `npm run package:chrome`
