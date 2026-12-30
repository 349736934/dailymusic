# MineRadio Local 1.5.2 security model

- Manifest V3 CSP is exactly `script-src 'self' 'wasm-unsafe-eval'; object-src
  'self'`. Executable code, transcription models, and WebAssembly are bundled.
- The default build has no Chrome permissions, host permissions, or OAuth block.
- Optional Google Sync uses only `identity`, `identity.email`, the Google Drive
  API host, and `drive.appdata`. `MINERADIO_GOOGLE_OAUTH_CLIENT_ID` is public
  client metadata; no client secret is accepted or embedded.
- Provider gateway access is federated through one typed service-worker
  boundary. Every configured provider contributes only its exact HTTPS origin
  as an optional permission; fixed, code-defined operation descriptors reject
  caller-supplied URLs, methods, headers, and cookies. Provider page code does
  not fetch gateway data directly, and CSRF state remains isolated per provider
  in the worker. The temporary `netease:request` compatibility message resolves
  through the same descriptors.
- Optional NetEase uses one exact HTTPS origin as an optional host permission.
  Server AppSecret/private-key/session-secret inputs are rejected by the Chrome
  build. The gateway pins official `@music163/ncm-cli` 0.1.7 and invokes a fixed
  command allowlist without a shell. Login state is isolated in owner-only
  per-session homes. Vercel restores a bounded allowlist of official CLI files
  from AES-256-GCM encrypted private Blob snapshots, uses runtime-bound HKDF
  keys derived from `SESSION_SECRET`, applies ETag conditional writes, and
  deletes the snapshot on logout/expiry. Logs and diagnostics are excluded.
- Optional Spotify is built only when one exact HTTPS gateway origin is
  configured. That build adds the existing Chrome `identity` permission but
  does not add `identity.email`; Google Sync separately controls whether
  `identity.email` is present. The page can request only the fixed
  `provider:begin-oauth` Spotify operation after the optional gateway
  permission is granted. The service worker validates the exact
  `accounts.spotify.com/authorize` URL, exact production Chromium callback,
  scopes, PKCE method/challenge, and one-time state before returning the
  callback to the gateway. Concurrent/replayed page starts, wrong redirects,
  state mismatches, denial, cancellation, and timeout fail closed.
- Spotify authorization codes and state are transient worker-only values;
  Spotify access/refresh tokens never enter page code, extension storage, logs,
  or release files. The isolated gateway stores provider tokens only in an
  AES-GCM encrypted per-user private-Blob session selected by an opaque
  HttpOnly cookie. There is no Spotify client secret. Fixed routes expose only
  safe profile/search/playlist/playlist-item/saved-track metadata. Playback,
  audio, lyrics, email, follow, write, SDK, remote script, and remote-control
  routes/capabilities remain absent or false.
- QQ Music is a registered capability-false provider boundary with
  `blocked_by_provider` status and `networkEnabled: false`. Qishui is a
  registered zero-network Coming Soon boundary, and Kugou remains
  presentation-only. None has a host permission, fetch, socket,
  authentication, account-data, or playback path.
- Qishui specifically contains no Passport/Douyin endpoint, opaque request
  signer, account-state storage, polling timer, protected-media decryptor,
  entitlement bypass, or remote executable asset. Its stable provider methods
  return only empty data or `CAPABILITY_UNAVAILABLE`.
- Spotify stays unconfigured, permission-free, and zero-network in the normal
  production build until an exact gateway URL is supplied. The gateway keeps
  every Spotify capability false unless `SPOTIFY_VERIFIED_READ_ONLY=1` is set
  after real packaged-extension account QA; credential-free tests and a local
  Vercel production build are not represented as live-provider verification.
- Google page messages are same-extension typed operations. OAuth tokens remain
  in the service worker, non-interactive token access is used for normal sync,
  and a 401 causes one bounded eviction/retry.
- The sync schema is an allowlist, is limited to 4 MiB, rejects unsafe
  fingerprints/replica IDs, strips excluded objects recursively, and creates a
  local backup before applying a merge.
- Lyric lookup accepts only registered authorized providers. It does not scrape
  Google or unofficial lyric sites and does not call private NetEase endpoints.
- Build and archive checks reject private-key blocks, client secrets, bearer
  credentials, source maps, remote code, inline handlers, `eval`, and dynamic
  `Function`. They also reject NetEase CLI credentials/state, unofficial
  `NeteaseCloudMusicApi`, and private `/weapi` or `/eapi` routes from the Chrome
  and gateway release paths.

The latest official `@music163/ncm-cli` 0.1.7 server dependency tree currently
has upstream npm audit findings in legacy build/image helpers, with no
lockfile-safe `npm audit fix`. The gateway never exposes a shell or arbitrary
CLI arguments, and the Chrome and source release ZIPs exclude all gateway
`node_modules`. This remains a server maintenance risk to re-audit when an
official CLI update is published; it is not represented as vulnerability-free.

External credentials still required for optional live integrations:

1. Google Sync: a Google Cloud Chrome Extension OAuth client bound to the final
   extension ID, Drive API enabled, and `MINERADIO_GOOGLE_OAUTH_CLIENT_ID` at
   build time. No secret is required or allowed.
2. NetEase: the HTTPS gateway, its official NetEase application credentials and
   `SESSION_SECRET` stored server-side, one private Vercel Blob connection,
   `NETEASE_CLI_RUNTIME=vercel-blob`, the exact published extension origin, and
   the exact `MINERADIO_NETEASE_GATEWAY_URL` build value.
3. Spotify: a Spotify Development Mode application owned by an eligible
   account, exact production Chromium redirect, public client ID, private
   Vercel Blob connection, server encryption/session secrets, exact extension
   origin, a deployed isolated gateway, real consent/account QA, and the exact
   `MINERADIO_SPOTIFY_GATEWAY_URL` build value. No Spotify client secret is
   required or allowed.

Local Music, visuals, lyrics/captions, playlists, and both languages need no
credential.
