# Chrome Web Store listing — MineRadio Local 1.5.2

## Name

MineRadio Local — Your Music, Visualized

## Short summary

Play your music with nine MineRadio visuals, bilingual lyrics and private on-device captions; optionally connect official NetEase features.

## Detailed description

MineRadio Local turns music files you choose into an immersive audiovisual
space in Chrome. Local music remains local and audio is not uploaded.

Import a song or folder and use MineRadio's original reactive stage: all nine
original visual presets, complete browser-compatible controls, User FX Archive,
album artwork, metadata, lyrics, particles, shaders, camera motion, queue,
playlists, and 3D shelf. If a local track has no usable timed lyric, the bundled
on-device transcription model can generate English or Mandarin captions. Automatic captions
may be inaccurate.

Version 1.5.2 preserves the unified bilingual Account center and adds a
serverless-safe official NetEase QR boundary through the configured Daily Music
gateway. Qishui Music, Kugou Music, and QQ
Music are clearly disabled Coming Soon entries and perform no network or login
activity. The underlying 1.5.0 release added durable local-library deletion,
exact imported-track selection, optional private Google Drive app-data backup, ordered lyric
resolution, confidence-gated lyric alignment, and caption backend recovery. It
preserves the optional, capability-gated NetEase Cloud Music entry and the
Qishui Music zero-network Coming Soon entry. When configured and explicitly
connected, only NetEase authentication passes through Daily Music's secure
HTTPS gateway to the pinned official `@music163/ncm-cli` 0.1.7 QR flow. Local audio, filenames, local lyrics,
local playlists, captions, visual settings, and User FX never pass through that
gateway.

The NetEase developer private key and isolated CLI state stay server-side and
are never sent to the browser. The sealed gateway browser session expires automatically and the
per-login state is removed on logout/expiry. Daily Music never receives the
user's NetEase password. The gateway stores only bounded encrypted official CLI
state in a private Vercel Blob so authorization can survive separate function
invocations; it removes that state on logout/expiry. Profile, discovery,
lyrics, and playback capabilities remain disabled pending exact official
contract verification.
The source also contains a separately gated official Spotify read-only metadata
boundary. It appears as not configured and makes no request in builds without
an approved Spotify gateway URL. After separate production verification, a
configured build can use Chrome Identity and an isolated HTTPS gateway for
Spotify profile, search, playlist, playlist-item, and saved-track metadata.
Spotify playback, audio, lyrics, downloads, email, follows, writes, remote
control, SDK code, and remote executable scripts are not included. Do not claim
this Spotify option in the live store listing until packaged-extension account
QA and the server capability gate have both passed.
MineRadio uses no analytics, no advertising, and no tracking.

Features:

- Nine original MineRadio visual presets and complete browser-compatible controls
- User FX Archive save/load/rename/delete/import/export/share/persistence
- Live English and Simplified Chinese switching without interrupting playback
- Local file/folder/drag-and-drop import and persistent local playlists
- Embedded metadata, artwork, lyrics, and matching LRC sidecars
- Private bundled on-device English/Mandarin automatic captions
- Playback, seeking, volume, repeat, shuffle, queue, and 3D playlist shelf
- Optional official NetEase QR-login UI through one secure persistent gateway
- Gated official Spotify PKCE sign-in and read-only metadata UI when separately
  configured and production-verified; no Spotify playback
- Qishui Music, Kugou Music, and QQ Music shown truthfully as Coming Soon, with
  no networking
- Persistent deletion tombstones; folder reconnection cannot resurrect a
  deleted entry, while explicit re-import restores it without deleting the file
- Optional Google Sync through Chrome Identity and private Drive appDataFolder
- Ordered lyric resolution with tested confidence thresholds and no scraping
- WebGPU automatic-caption generation with graceful bundled WASM fallback
- No analytics, no ads, no tracking, and no remotely hosted executable code

MineRadio does not provide or download local music. Users must have lawful
access to audio they import.

## Prominent data disclosure

User-provided local content is processed on-device and may be retained only in
the user's Chrome profile. Temporary PCM for transcription is not persisted.
Audio is not uploaded. Automatic captions may be inaccurate.

Optional NetEase login contacts the configured Daily Music HTTPS gateway only
after the user selects NetEase and grants the exact optional host permission.
The gateway handles the minimum official QR authorization and isolated
server-side CLI state needed for that action. It does not receive local music and does
not build an analytics, advertising, or listening-history profile.

Optional Spotify access contacts only its separately configured exact HTTPS
gateway after the user selects Spotify, grants that optional origin, and starts
Chrome Identity consent. The worker transiently handles the callback code/state;
the page and extension storage never receive them, and Spotify access/refresh
tokens remain in encrypted expiring server sessions. Safe Spotify account and
read-only catalogue/library metadata requested by the user may be displayed.
No Spotify audio, lyrics, playback, downloads, writes, email, follows,
analytics, or advertising data path exists.

Optional Google Sync runs only after explicit Google sign-in and Sync now. It
uses the minimum `drive.appdata` scope and one private bounded appDataFolder
document. Synced data is limited to selected settings, visual/User FX state,
playlist names and stable-fingerprint membership, non-descriptive track
duration/size/modified metadata and stable fingerprints, deletion tombstones,
current playback fingerprint/position, lyric timing offsets, and bounded
listening totals. Audio files are never uploaded or synced. Track titles,
artist names, album names, filenames, artwork, lyrics, captions/generated
caption data, raw PCM, file handles/paths, custom background media,
credentials, and tokens are excluded.

## Single purpose

MineRadio Local is a user-controlled music player and audio-reactive visual
experience for local audio, with optional account surfaces. NetEase login does
not add streaming or discovery capability in 1.5.2.

## Permission justification

The normal unconfigured build requests no Chrome permissions or host access. A
configured NetEase build declares one exact, approved HTTPS gateway origin as
an optional host permission. Chrome asks only when the user chooses Connect;
denial leaves Local Music, captions, visuals, playlists, and bilingual UI fully
functional. There are no mandatory, wildcard, Qishui, or direct provider
service host permissions. A separately configured Spotify build adds only
`identity` and its exact HTTPS gateway as an optional host permission;
`identity.email` is not added unless Google Sync independently requires it.

A configured Google Sync build uses only `identity`, `identity.email`,
`https://www.googleapis.com/*`, and the minimum
`https://www.googleapis.com/auth/drive.appdata` scope. It contains no client
secret. If the OAuth client ID is absent, Google Sync fails closed with a
bilingual not-configured state and Local Music remains fully offline-capable.

## Privacy practices answers

- User-provided local content: handled on-device; never transmitted
- Authentication information: short-lived optional NetEase/Spotify gateway
  sessions and Chrome-managed Google OAuth token; provider tokens are never
  exposed to the page or sync document
- Personally identifiable information: optional NetEase/Spotify profile fields
  and Google account email shown to the authorized user; no MineRadio account database
- Financial information, location, web history, and website content: not collected
- User activity outside MineRadio: not collected
- Analytics, advertising, tracking, sale, or unrelated transfer: none
- Human review of user content: none
- Remote executable code: none

## Category

Fun

## Suggested support text

For help, file an issue in the official MineRadio repository with Chrome
version, operating system, and reproduction steps. Never attach music, account
credentials, session values, or private media.

## Publisher checklist

- Upload `Daily-Music-1.5.2.zip` with `manifest.json` at the ZIP root.
- Publish an HTTPS privacy-policy URL matching `privacy.html`.
- Declare locally handled user-provided content and optional authentication/
  profile handling exactly as described above.
- Justify the exact optional gateway origin; do not request broad host access.
- If Google Sync is enabled, configure a Chrome Extension OAuth client for the
  final extension ID, enable Drive API, and justify only `drive.appdata`.
- State that NetEase full-track playback remains disabled/unavailable.
- If Spotify is enabled only after its real QA gate passes, disclose the exact
  optional gateway origin, four read-only scopes, displayed metadata, and that
  Spotify playback/audio/lyrics/writes are unavailable.
- Add screenshots of import, captions, visuals, provider selector, and playlists.
- Verify the publisher contact email, distribution, and regions before review.
