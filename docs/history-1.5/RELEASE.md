# MineRadio Local 1.5.2 release notes

MineRadio Local 1.5.2 keeps the complete 1.5.1 account-center release, the
1.5.0 Hybrid Integration foundation, and all nine original MineRadio visual
presets. Google remains optional, NetEase adds a Vercel-safe official CLI
QR-login runtime, and Qishui, Kugou, and QQ Music are disabled Coming Soon
entries with no network, authentication, playback, or permissions.

The source contains a separately gated official Spotify read-only metadata
provider and isolated Vercel gateway. It uses Authorization Code with PKCE and
the exact production Chrome Identity callback. The page never receives the
callback code/state or provider tokens, the service worker does not persist
them, and access/refresh tokens remain only in encrypted expiring server-side
sessions selected by an opaque HttpOnly cookie. Approved scopes are limited to
`user-read-private`, `user-library-read`, `playlist-read-private`, and
`playlist-read-collaborative`; playback, audio, lyrics, downloads, writes,
email, follows, remote control, SDK, and remote executable scripts are absent.
Spotify remains disabled in the production package until a Spotify Development
Mode app, exact redirect, isolated gateway, and real packaged-extension
production account QA all pass. Credential-free unit/build verification is not
represented as live Spotify functionality.

The NetEase gateway pins `@music163/ncm-cli` 0.1.7 and enables only
authentication. Chrome receives a local QR image and safe status/account
fields, never a password, developer key, token, cookie, authorization URL,
path, or raw CLI output. Vercel restores only bounded official CLI config/device
files from an AES-256-GCM encrypted private Blob and removes them on
logout/expiry. Profile, search, playlists, liked songs, recommendations,
lyrics, artwork, metadata, quality selection, and playback remain disabled
until their exact official contracts are live-tested.

Deletion is now durable: an IndexedDB tombstone is written atomically with
library/playlist/cache cleanup. Reconnecting a folder respects the tombstone;
explicit re-import clears it. The file on the device is never deleted. Imports
return `importedTrackIds`, merge by stable ID, select the first successful new
import, and start it at 0:00. Restoration/reconnection never autoplay.

Optional Google Sync uses Chrome Identity plus Google Drive appDataFolder and
the minimum `drive.appdata` scope. It has no hosted MineRadio sync gateway and
no embedded secret. Audio files are never uploaded or synced. See `PRIVACY.md`
for the exact data allowlist and exclusions. Without
`MINERADIO_GOOGLE_OAUTH_CLIENT_ID`, the feature fails closed and Local Music is
unaffected.

Lyrics now follow an ordered resolver. Existing valid timed lyrics win;
authorized provider results are matched by metadata; plain lyrics are aligned
only when dynamic-programming coverage, confidence, and unmatched-span
thresholds pass. Lower-confidence output cannot replace timed lyrics and
timestamps are not fabricated. NetEase online lyrics are disabled in 1.5.2
because no stable official lyric data command was verified. Qishui, Kugou, and
QQ Music stay zero-network/Coming Soon. Automatic captions retry
WebGPU failures once on the bundled WASM backend.

Release archives:

- `Daily-Music-1.5.2.zip`
- `Daily-Music-Source-1.5.2.zip`

Live Google Drive sync requires the external configuration described in
`SECURITY.md`. Real NetEase QR authorization, independent encrypted-Blob session
restoration, and logout passed against the deployed 1.5.2 gateway. The official
login result did not expose stable profile fields, so profile and every content
capability remain disabled.

Optional Spotify production enablement separately requires the public Spotify
client ID, exact Chromium redirect, eligible Development Mode owner/account,
private Vercel Blob connection, gateway encryption/session secrets, exact
extension origin, deployment, and real consent/account QA described in
`docs/SPOTIFY_GATEWAY_DEPLOYMENT.md`. No Spotify client secret is required or
allowed. The release must continue to show Spotify as not configured until that
gate has passed.
