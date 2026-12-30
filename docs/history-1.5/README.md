# MineRadio Local 1.5.2 — Chrome Extension

MineRadio Local is the Chrome edition of the original MineRadio visual music
player. Version 1.5.2 preserves the complete 1.5.1 experience: all nine
original visual presets, browser-compatible customization, User FX Archive,
local library and playlists, lyrics, bilingual UI, and private on-device
English/Mandarin automatic captions through on-device transcription. Audio is not uploaded.
Automatic captions may be inaccurate.

Local music remains local. Files, filenames, artwork, lyrics, playlists,
captions, playback state, visuals, and settings stay in the user's Chrome
profile. English and Simplified Chinese can be switched live without restarting
playback or changing the queue, captions, visual, customization, or position.

Version 1.5.0 added durable deletion tombstones, exact imported-track selection,
an optional Google Drive `appDataFolder` backup, ordered authorized lyric
resolution, confidence-gated plain-lyric alignment, and WebGPU-to-WASM caption
recovery. Deleting a library entry never deletes the device audio file. Folder
reconnection respects its tombstone; an explicit re-import clears that
tombstone and restores the track. Startup restoration and reconnection never
autoplay.

Version 1.5.1 replaced the separate Music Services and Google Sync buttons with
one permanent bilingual Account center. Its dark two-column interface keeps
Google Sync and the existing official NetEase gateway architecture together
without changing their security boundaries. Qishui Music, Kugou Music, and QQ
Music are visible only as disabled Coming Soon services and have no login,
network, playback, provider registration, or host permission.

Version 1.5.2 upgrades the official NetEase login boundary for Vercel. The
gateway pins `@music163/ncm-cli` 0.1.7 and restores only bounded encrypted CLI
state from a private Vercel Blob between serverless invocations. Only QR
authentication is enabled; every discovery, lyrics, playlist, metadata, and
playback capability remains disabled until its official contract is separately
verified.

## Optional Google Sync

Google login is optional and independent of Local Music and NetEase. Without
`MINERADIO_GOOGLE_OAUTH_CLIENT_ID`, the UI fails closed with a bilingual “not
configured” state and the manifest requests no Identity permission, OAuth
scope, or Google host. A configured Chrome Extension OAuth client uses
`chrome.identity`, the minimum `drive.appdata` scope, and one private bounded
JSON document in Google Drive `appDataFolder`. No client secret belongs in the
extension.

Synced data is limited to selected settings, visual state, User FX snapshots,
playlist names/membership by stable fingerprint, non-descriptive track
duration/size/modified metadata and stable fingerprints, deletion tombstones,
current playback fingerprint/position, lyric timing offsets, and bounded
listening totals. Audio files are never uploaded or synced. Track titles,
artist names, album names, filenames, artwork, lyrics (including
provider-fetched lyrics), captions/generated caption data, raw PCM, file
handles/paths, custom background media, credentials, and tokens are also
deliberately excluded.

## Account and music services in 1.5.2

- **Local Music** is always available and independent of every network service.
- **NetEase Cloud Music** is an optional, capability-gated integration. A
  production build may request access to one configured Daily Music HTTPS
  gateway only after the user chooses Connect. The gateway uses the pinned
  official `@music163/ncm-cli` 0.1.7 QR flow. The user
  scans in the official NetEase app; Daily Music never receives the password.
- **Qishui Music**, **Kugou Music**, and **QQ Music** are displayed as Coming
  Soon and make no network requests.

The NetEase developer private key and official CLI state remain server-side and
are never sent to the extension. On Vercel, each isolated CLI home is restored
from a bounded AES-256-GCM encrypted private Blob snapshot, checked with the
official CLI, checkpointed conditionally, and removed on logout/expiry. The
gateway uses a sealed browser session, performs no analytics or advertising,
and does not receive local audio. Version 1.5.2 enables only authentication.
Profile, search, playlists, liked songs, recommendations, lyrics, artwork,
metadata, quality selection, and full-track playback remain disabled until
their exact official JSON contracts and rights are live-verified.

An unconfigured public build requests no host access. A configured NetEase build
declares one exact HTTPS gateway origin as an optional host permission; it has
no broad or mandatory host permission. Denying that optional permission affects
only NetEase. Local playback and every local feature keep working.

## Load the extension locally

1. Run `npm install` in the repository root.
2. Run `npm run build:chrome` for the local-only build, or set an approved
   `MINERADIO_NETEASE_GATEWAY_URL=https://...` origin for a provider build.
   Set `MINERADIO_GOOGLE_OAUTH_CLIENT_ID=...apps.googleusercontent.com` only for
   a reviewed Google Sync build.
3. Open `chrome://extensions`, enable Developer mode, and choose Load unpacked.
4. Select the generated `chrome-extension/` directory.
5. Open MineRadio from its toolbar icon.

Import audio with Import Music, Import Folder, or drag-and-drop. MineRadio asks
for local-data consent before the first import. If a persisted directory handle
needs permission after restart, use Reconnect Library.

## Automatic captions

The transcription runtime, English/Mandarin model, and WebAssembly assets are
bundled. Remote model loading is disabled. Temporary raw PCM is held in memory
and is not persisted. Completed captions may be cached in IndexedDB; timed LRC
or embedded lyrics take precedence.

Lyrics resolve in this order: valid embedded/sidecar timed lyrics, verified
local timed cache, authenticated capability-gated provider lyrics, plain lyrics
aligned to local speech segments only above tested confidence thresholds and coverage limits,
on-device captions, then unsynchronized plain/fallback text. Original timed
lyrics are never replaced by a lower-confidence result, and timestamps are not
fabricated. NetEase online lyrics remain disabled in 1.5.2 because no stable
official lyrics data command has been verified; embedded, sidecar, local cache,
alignment, and caption fallbacks remain available. Qishui, Kugou, and QQ Music
remain zero-network/Coming Soon.

## Build and verification

- `npm run build:chrome` generates `chrome-extension/` and verifies the manifest,
  CSP, provider boundary, nine presets, visual assets, User FX contract,
  dictionaries, captions, optional gateway permission, and secret exclusions.
- `npm run test:chrome` runs source, gateway-client, provider, UI, persistence,
  security, privacy, and generated-package tests.
- `npm run test:chrome:runtime` runs the real Chromium local-audio acceptance
  suite, including all nine visuals and live language switching.
- `npm run package:chrome` creates the versioned extension and source archives.

See `privacy.html`, `STORE_LISTING.md`, and
`docs/NETEASE_GATEWAY_DEPLOYMENT.md` in the source repository. The gateway is
contacted only for user-selected optional NetEase functionality. Its
short-lived session expires automatically or is removed on logout; there is no
listening-history database, tracking, ads, or analytics.

## Supported local formats

Import recognizes MP3, M4A/MP4 audio, AAC, FLAC, OGG, Opus, WAV, and WebM.
Actual decoding support depends on Chrome and installed platform codecs.

MineRadio is GPL-3.0-only; see `LICENSE`, `NOTICE.md`, and the caption asset
third-party notices in the corresponding source archive.
