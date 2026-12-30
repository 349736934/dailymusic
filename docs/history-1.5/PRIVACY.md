# MineRadio Local 1.5.2 privacy summary

Local Music works without Google, NetEase, or Spotify and while offline. Imported audio,
artwork, embedded/sidecar lyrics, generated captions, and custom background
media are processed on-device. Audio is not uploaded. Temporary transcription
PCM is not persisted. Automatic captions may be inaccurate.

Google Sync is optional. In a configured build, an explicit sign-in and
`Sync now` use `chrome.identity` and only the Google Drive `drive.appdata`
scope. The extension stores one private bounded JSON document in Drive
`appDataFolder`. No Google client secret is embedded.

Synced data:

- selected application settings and language;
- current visual state and User FX snapshots;
- playlist names and membership by stable track fingerprint;
- non-descriptive local track duration/size/modified metadata and stable
  fingerprints;
- deletion tombstones;
- current playback fingerprint and position;
- user lyric timing offsets; and
- bounded listening totals.

Deliberately excluded from Google Sync:

- audio files or audio bytes;
- artwork and custom background media;
- embedded, sidecar, provider-fetched, or generated lyrics;
- captions, generated caption data, speech segments, and raw PCM;
- track titles, artist names, album names, filenames/relative paths, file
  handles, and local URLs;
- custom font media; and
- passwords, AppSecrets, private keys, OAuth tokens, provider sessions, or any
  other credential.

Optional NetEase login uses only a configured HTTPS gateway after
user action. The gateway invokes the pinned official `@music163/ncm-cli` 0.1.7
QR flow. The developer credential and isolated official CLI login state stay on
the server; Daily Music never receives the user's password, raw token, cookie,
authorization URL, or CLI file. The sealed browser session expires
automatically, and server state is removed on logout/expiry. On Vercel, the
minimum bounded official CLI config/device files are encrypted with
AES-256-GCM and stored in a private Blob solely so QR authorization can survive
separate serverless invocations. Logs, diagnostics, local music, listening
history, and extension data are excluded. Profile, discovery, lyrics, and
full-track playback remain disabled because their exact official contracts
have not been live-verified. Qishui, Kugou, and QQ Music are
zero-network/Coming Soon entries.

Optional Spotify access is disabled unless the extension is built with one
exact reviewed HTTPS Spotify gateway origin and that gateway has separately
passed production account QA. After the user selects Spotify, grants that exact
optional host permission, and chooses Connect, Chrome Identity opens Spotify's
official Authorization Code with PKCE consent flow. The authorization callback
code and one-time state exist only transiently in the extension service worker;
they are never sent to the page or written to local/Chrome storage. Spotify
access and refresh tokens never enter the extension. They remain in an
encrypted, per-user, expiring server session selected by an opaque HttpOnly
cookie.

The approved Spotify scopes are limited to `user-read-private`,
`user-library-read`, `playlist-read-private`, and
`playlist-read-collaborative`. A verified configured gateway may return the
signed-in user's safe profile plus read-only search, playlist, playlist-item,
and saved-track metadata. This can include Spotify account display information
and provider-supplied titles, artist/album names, playlist names/descriptions,
artwork links, and Spotify links needed to show the requested results. Spotify
data is not added to Google Sync. Spotify playback, audio, downloads, lyrics,
email, follows, writes, remote control, analytics, and advertising are not
implemented. The current production capability gate remains off until the real
redirect, consent, metadata, refresh, denial, expiry, reload, and logout flow
has been verified from the packaged extension.

Provider gateway requests pass through a typed extension service-worker
boundary that accepts only code-defined provider operations and exact optional
HTTPS origins. Web-page code cannot choose an arbitrary destination, method,
header, or cookie. Provider CSRF/session state is not exposed to the page and
is isolated by provider in the worker. Spotify OAuth can only begin through a
dedicated worker operation after user action; direct page calls to its OAuth
start/complete routes are rejected. The registered QQ Music and Qishui boundaries have every network/account
capability disabled, so neither service receives data from this release.

MineRadio has no analytics, advertising, tracking, or remote executable code.
Use and transfer of Google API information adheres to the Chrome Web Store User
Data Policy, including Limited Use requirements. See `privacy.html` for the
publishable policy.
