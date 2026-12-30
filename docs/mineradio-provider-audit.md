# Mineradio provider donor audit

Date: 2026-08-26

## Scope and immutable baselines

This document audits the separate Mineradio `main` checkout as a read-only donor
for Daily Music. It does not authorize a provider implementation by itself.

- Daily Music source (authoritative):
  `<project>/.worktrees/automatic-captions`
- Protected Daily Music checkpoint:
  `e0dd4180ea4df2b9c73b437ce7da94c05989ae3e`
- Read-only Mineradio donor:
  `<project>`
- Audited donor revision:
  `4e17cd8b76806311921c2d21477cb14c220c2eae`
- Donor license: `GPL-3.0-only`
- Daily Music license: `GPL-3.0-only`

Daily Music's verified NetEase 1.5.2 serverless session architecture remains
authoritative. The donor's local `NeteaseCloudMusicApi` cookie implementation
must not replace it.

## Method

The audit searched the complete donor for provider names and for authentication,
session, catalogue, library, lyric, playback, entitlement, route, API, and
persistence terminology. It then traced:

1. imports and dependencies;
2. backend functions and routes;
3. Electron/preload boundaries;
4. frontend callers and shared state;
5. persistence files and cleanup;
6. provider-specific tests;
7. license and third-party notices; and
8. the corresponding Daily Music source boundary.

The audit found an additional Kugou implementation. It is recorded because it
is part of the donor dependency graph, but Kugou is not in the approved
QQ/Qishui/Spotify implementation sequence.

## Decision vocabulary

| Status | Meaning |
| --- | --- |
| `ALREADY_IMPLEMENTED_DAILY_MUSIC` | The target already has the preferred implementation. |
| `DIRECT_ADAPT` | Provider-neutral normalization or UI behavior can be adapted without importing its transport. |
| `REWRITE_FOR_GATEWAY` | The capability is desirable but authentication, secrets, or network access must live behind a per-user HTTPS gateway boundary. |
| `SERVER_ONLY` | It must never execute in a Chrome page/service-worker bundle. |
| `CHROME_INCOMPATIBLE` | It depends on Electron, Node filesystem/process APIs, or a localhost server. |
| `EXPERIMENTAL` | Useful evidence only; it is not production-ready or officially verified. |
| `NOT_REQUIRED` | It is outside the approved release scope. |
| `SECURITY_EXCLUDED` | It violates or cannot yet satisfy the approved security/provider-policy boundary. |
| `BLOCKED_BY_PROVIDER` | No supported provider mechanism has been established. |

## Executive findings

1. The donor is not organized around a backend provider interface. `server.js`
   owns NetEase and most QQ logic directly, imports Qishui/Spotify helpers, and
   exposes a large route switch. Its frontend repeats provider conditionals in
   search, account, playlists, lyrics, track actions, and playback.
2. Daily Music already has the better architectural starting point:
   `providers/models.js`, `providers/music-provider.js`, provider-specific
   objects, capability errors, a queue/playback bridge, and a hardened gateway.
3. Spotify is the only audited donor integration based entirely on a documented
   public provider API. Its PKCE concepts and normalized metadata are useful,
   but its Electron localhost callback and disk token store are not Chrome
   compatible. Its library calls also need revalidation against Spotify's 2026
   endpoint changes before use.
4. QQ uses captured QQ Music cookies and undocumented web/mobile endpoints,
   including signed `musicu.fcg` calls and direct URL probes. No public official
   end-user API contract is established in the donor. Login, catalogue, library,
   lyric, and playback are therefore blocked for a public Chrome release unless
   QQ provides an approved mechanism.
5. Qishui combines three different systems: Douyin Open Platform OAuth, an
   Electron Passport Web QR/signing port, and private PC/web/vehicle APIs. Only
   the documented Open Platform boundary is a possible future gateway candidate;
   it does not currently prove general catalogue, library, lyrics, or playback
   support. The current Daily Music zero-network Coming Soon provider must remain
   unchanged until an approved official capability is demonstrated.
6. Qishui audio decryption recovers keys from `spade_a`, decrypts AES-CTR MP4
   samples, and rewrites encrypted sample metadata. It is `SECURITY_EXCLUDED`.
7. Kugou contains hard-coded signing salts, captured-cookie auth, HTTP catalogue
   routes, unofficial gateway calls, and direct playback resolution. It is both
   outside the approved sequence and unsuitable for porting as written.
8. Provider-neutral donor ideas worth adapting are source-qualified IDs,
   independent concurrent search with failure isolation, lazy playlist paging,
   explicit entitlement states, account-action capability checks, and preserving
   the existing queue/visual/audio graph.

## Daily Music target inventory

| Target file | Current responsibility | Audit implication |
| --- | --- | --- |
| `chrome-extension-src/providers/models.js` | Normalizes provider IDs, tracks, playlists, accounts, and boolean capabilities. | Extend rather than replace. Add richer auth/playback capability fields and normalized artist/album/lyrics/playback records. |
| `chrome-extension-src/providers/music-provider.js` | Registers providers, validates core methods, supplies capability-error fallbacks, and activates one provider. | Keep registry; separate “active library source” from concurrently available providers. Do not make remote providers replace Local Music. |
| `chrome-extension-src/providers/local-music-provider.js` | Authoritative offline local provider. | Must remain default and independent of all remote failures/auth. |
| `chrome-extension-src/providers/netease-music-provider.js` | Capability-gated NetEase provider using the verified gateway. | Preserve its transport/session behavior; make shared methods reusable without changing production capabilities. |
| `chrome-extension-src/providers/qishui-music-provider.js` | Zero-network Coming Soon provider. | Preserve until an approved official Qishui path is implemented and verified. |
| `chrome-extension-src/providers/gateway-client.js` | MV3 message bridge, currently hard-coded to NetEase. | Generalize to provider-scoped messages and optional origins; keep provider credentials out of the extension. |
| `chrome-extension-src/background.js` | Validates operations, maps them to the NetEase gateway, enforces optional host permission and CSRF. | Extract provider route descriptors and keep per-provider origin/operation allowlists. |
| `chrome-extension-src/provider-integration.js` | Adds normalized tracks to the existing queue and resolves playback without replacing the player. | Preserve. Add typed playback modes, provider errors, and failure isolation. |
| `chrome-extension-src/provider-ui.js` | Google and NetEase account UI; Qishui/Kugou/QQ disabled Coming Soon. | Convert NetEase-specific actions/renderers to provider descriptors. Add Spotify only after its design is approved. |
| `netease-gateway/src/*` | Encrypted, per-session, official CLI-backed NetEase gateway with capability gating. | Treat as the reference security boundary, not as a generic global-cookie server. |

Current production NetEase capabilities at this checkpoint are truthful:
authentication is enabled; profile, search, playlists, liked songs, lyrics,
metadata, and playback remain disabled because the pinned official CLI did not
verify those operations.

## Cross-provider donor frontend graph

| Concern | Donor implementation | Target decision |
| --- | --- | --- |
| Login/status | `public/js/modules/08-account/02-login-status.js`; `03-login-modal-flows.js`; `04-user-modal-logout.js`; Electron IPC in `desktop/main.js` and `desktop/preload.js` | Adapt UI state concepts only. Replace globals and provider `if` chains with registered auth descriptors. |
| Search | `public/js/modules/05-playback/07-search.js`: `activeSearchProvidersForMode`, `searchProviderUrl`, `fetchMusicSearchResults`, `mergeSongSearchResults` | `DIRECT_ADAPT` algorithms after model tests. Use provider promises independently so one rejection does not fail the whole search. |
| Playlist catalogue/detail | `public/js/modules/06-lyrics/01-playlist-panel-shell.js`; `02-playlist-detail.js`; `public/js/modules/04-shelf/03-content-list-manager.js` | Adapt paging and source-qualified playlist keys. Never merge remote playlists into local persistent playlist records. |
| Lyrics | `public/js/modules/06-lyrics/00-lyrics-fetch-parse.js` | Route through Daily Music's existing `lyrics/lyrics-resolver.js`; preserve embedded/sidecar/user lyrics priority. Provider lyrics must be an authorized source and are excluded from Google Sync. |
| Track actions | `public/js/modules/05-playback/06-track-detail-lyrics-actions.js`: `songAccountAdapter`, like/collection functions | Adapt capability-driven action descriptors. Do not show write actions a provider cannot perform. |
| Playback | `public/js/modules/05-playback/13-playback-start-audio.js`; `11-provider-fallback.js`; `03-beat/00-tempo-worker-cache-prefetch.js` | Keep Daily Music's existing playback/visual pipeline. Provider adapters resolve a typed playback source; no provider may create a new visual/audio graph. |
| Provider state | `public/js/modules/00-state/00-core-stores.js` contains separate globals for each provider | Reject global parallel state. Each provider owns serializable state and subscriptions. |
| Homepage recommendations | `public/js/modules/05-playback/03a-home-dashboard.js` | Future capability-gated consumer; not required for the first provider stages. |

## NetEase donor audit

Donor dependency: `NeteaseCloudMusicApi@^4.32.0` loaded directly by
`server.js`. Persistence is a plaintext configured cookie file (`.cookie` by
default), with an Electron web-login partition and manual-cookie route.

| Capability | Mineradio file | Function/Class | Dependencies | Server route | Frontend caller | Auth required | Browser compatible | Server required | Daily Music equivalent | Port strategy | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QR login | `server.js` | `login_qr_key`, `login_qr_create`, `login_qr_check`; `readCookieFromResponse` | `NeteaseCloudMusicApi`, filesystem cookie | `/api/login/qr/key`, `/create`, `/check` | `03-login-modal-flows.js`: `refreshQr`, `checkQr` | No to begin | No | Yes | Official `@music163/ncm-cli` QR via `netease-gateway` | Keep Daily Music implementation | `ALREADY_IMPLEMENTED_DAILY_MUSIC` |
| Embedded web login | `desktop/main.js` | `openNeteaseMusicLoginWindow`, cookie collection; IPC handlers | Electron session/BrowserWindow | Indirectly `/api/login/cookie` | `openNeteaseWebLogin` via preload IPC | No to begin | No | No local Electron only | None; not needed | Reject Electron login and cookie capture | `CHROME_INCOMPATIBLE` |
| Session/profile | `server.js` | `fetchNeteaseLoginInfo`, `getLoginInfo`, `normalizeLoginInfo`, `normalizeNeteaseVip` | Local plaintext cookie and private API library | `/api/login/status` | `02-login-status.js`: `refreshLoginStatus` | Yes | No | Yes | `getSession`; generic Connected state because official CLI returned no profile | Preserve capability gating; normalization may be reference only | `ALREADY_IMPLEMENTED_DAILY_MUSIC` |
| Logout | `server.js` | `logout`, `saveCookie('')` | Cookie file | `/api/logout` | `04-user-modal-logout.js` | Yes | No | Yes | Official CLI logout plus encrypted snapshot deletion and session-cookie clear | Keep Daily Music implementation | `ALREADY_IMPLEMENTED_DAILY_MUSIC` |
| Search | `server.js` | `handleSearch`, `mapSongRecord`, cover backfill | `cloudsearch`, `song_detail` | `/api/search` | `07-search.js` | No/optional cookie | No | Yes | Contract exists but production capability is false | Add only if official CLI/provider contract supports it | `BLOCKED_BY_PROVIDER` |
| Profile/VIP | `server.js` | `fetchNeteaseVipInfo`, `normalizeNeteaseVip` | `login_status`, `user_account`, `vip_info_v2`, `vip_info` | `/api/login/status` | account status UI and quality controls | Yes | No | Yes | Profile capability false | Normalization useful only after authoritative official data exists | `BLOCKED_BY_PROVIDER` |
| User playlists | `server.js` | `fetchNeteaseUserPlaylistsPage`, playlist paging/normalization | `user_playlist`, `playlist_detail`, `playlist_track_all` | `/api/user/playlists` | `01-playlist-panel-shell.js` | Yes | No | Yes | `getPlaylists` contract exists; capability false | Preserve target API; add a new official gateway transport method only if verified | `BLOCKED_BY_PROVIDER` |
| Playlist tracks | `server.js` | `fetchNeteasePlaylistDetailMeta`, `fetchNeteasePlaylistTrackIndex`, `fetchNeteasePlaylistTracksPage` | private API library | `/api/playlist/tracks` | `02-playlist-detail.js`, shelf manager | Usually yes | No | Yes | `getPlaylist` contract exists; capability false | Paging/normalization ideas are `DIRECT_ADAPT`; transport is blocked | `BLOCKED_BY_PROVIDER` |
| Liked songs/actions | `server.js` | `likelist`, `song_like_check`, `like_song`, playlist write helpers | private API library, local cookie | `/api/song/like/check`, `/like`, `/playlist/add-song`, `/playlist/create` | `06-track-detail-lyrics-actions.js` | Yes | No | Yes | `getLikedSongs` read contract; no write contract yet; capability false | Do not add without official supported operations and explicit scopes | `BLOCKED_BY_PROVIDER` |
| Album/artist/comments | `server.js` | `handleNeteaseAlbumDetail`, artist/comment helpers | private API library | `/api/album/detail`, `/artist/detail`, `/song/comments*` | track detail module | Mixed | No | Yes | Not exposed by target provider interface | Optional future normalized metadata only | `NOT_REQUIRED` |
| Lyrics | `server.js` | `lyric`, `lyric_new` route normalization | private API library | `/api/lyric` | `00-lyrics-fetch-parse.js` | No/optional | No | Yes | Target lyric provider interface exists; NetEase capability false | Add only through authorized official interface; never sync fetched lyrics to Drive | `BLOCKED_BY_PROVIDER` |
| Direct playback/quality | `server.js` | `resolveNeteaseDirectSongUrl`, `handleSongUrl`, trial and audio probes | `song_url_v1`, `song_url`, cookie/VIP | `/api/song/url` | `13-playback-start-audio.js` | Entitlement-dependent | No | Yes | `getPlayback` contract exists; capability false | Do not port private URL resolution | `SECURITY_EXCLUDED` |
| Same-track fallback | `server.js` | `findNeteaseSameTrackCandidates`, `resolveNeteaseSameTrackPlayback` | private search/detail/playback endpoints | `/api/song/url` query hints | playback module | Mixed | Algorithm yes; transport no | Yes for provider calls | No direct equivalent | Metadata matching/scoring may be adapted later with strict identity tests; playback source stays official | `EXPERIMENTAL` |
| Podcasts/recommendations/listen sync | `server.js` | discovery, DJ, scrobble, recent/listen helpers | private API library | `/api/discover/home`, `/api/podcast/*`, `/api/listen/*` | home and podcast modules | Mixed | No | Yes | Not in current target provider contract | Defer | `NOT_REQUIRED` |

### NetEase conclusion

The donor provides useful normalization and pagination examples but no transport
that is safer or more official than the existing Daily Music gateway. No donor
NetEase route should be copied into 1.5.2. Additional capability flags stay
false until the pinned official CLI or a separately approved official API is
verified end to end.

## QQ Music donor audit

QQ logic is split between `server.js`, `qq-vip-api.js`, Electron login-window
code in `desktop/main.js`, and the shared frontend modules. There is no QR API
route. Electron opens official QQ pages, observes session cookies, warms a
player page until `qm_keyst`/equivalent appears, then sends the full cookie to
`/api/qq/login/cookie` and stores it in `.qq-cookie`.

| Capability | Mineradio file | Function/Class | Dependencies | Server route | Frontend caller | Auth required | Browser compatible | Server required | Daily Music equivalent | Port strategy | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Web login/cookie capture | `desktop/main.js` | `openQQMusicLoginWindow`, `readQQLoginCookieHeader`, `qqCookieHasPlaybackLogin` | Electron BrowserWindow/session, filesystem via server | `/api/qq/login/cookie` | `openQQWebLogin`, manual cookie panel | Yes | No | Current route yes | QQ is disabled Coming Soon | Do not capture or accept raw account cookies; require an official approved auth path | `SECURITY_EXCLUDED` |
| Login status/profile | `server.js` | `getQQLoginInfo`, `normalizeQQProfile` | captured cookie; undocumented profile route | `/api/qq/login/status` | `refreshQQLoginStatus` | Yes | No | Yes | No provider | Future gateway only after official contract | `BLOCKED_BY_PROVIDER` |
| Entitlement/VIP | `qq-vip-api.js`; `server.js` | `resolveQQVipFromProbes`, `qqVipEntitlementRights`, stale-positive cache | undocumented `musicu.fcg` probes, cookie | included in status/playback | status and quality UI | Yes | Pure normalization is portable; data source is not | Yes | Generic capabilities only | Reuse no probe code. An explicit unknown/verified entitlement model may be adapted | `SECURITY_EXCLUDED` |
| Search | `server.js` | `qqFullSongSearch`, `qqSmartboxSearch`, `handleQQSearch`, mapping helpers | signed mobile `musics.fcg`, smartbox web route | `/api/qq/search` | `07-search.js` | No/optional cookie | No | Yes | No provider | Require documented official catalogue API | `BLOCKED_BY_PROVIDER` |
| Track/artist/album metadata | `server.js` | `qqSongDetail`, `handleQQArtistDetail`, `handleQQAlbumDetail`, cover helpers | undocumented web/mobile endpoints | `/api/qq/artist/detail`, `/album/detail` | track detail module | Mixed | No | Yes | Generic target models | Normalizers may be independently rewritten after an official source exists | `BLOCKED_BY_PROVIDER` |
| User playlists/liked tracks | `server.js` | `handleQQUserPlaylists`, `fetchQQ*Playlists`, `handleQQLikedPlaylistTracks` | captured cookie; undocumented endpoints | `/api/qq/user/playlists`, `/playlist/tracks` | playlist panel/shelf | Yes | No | Yes | Generic playlist model only | Gateway rewrite only with official account API | `BLOCKED_BY_PROVIDER` |
| Lyrics | `server.js` | `handleQQLyric`, base64 decode, legacy fallback | undocumented `musicu.fcg` and lyric route | `/api/qq/lyric` | lyric route selector | Mixed | No | Yes | Existing lyric resolver | Do not scrape/private-call. Add only an authorized provider lyric adapter | `BLOCKED_BY_PROVIDER` |
| Comments | `server.js` | `handleQQSongComments` | undocumented comment endpoint | `/api/qq/song/comments` | track detail module | No/optional | No | Yes | None | Not part of provider contract | `NOT_REQUIRED` |
| Playback/quality | `server.js` | `handleQQSongUrl`, vkey request, URL probe, restriction classifier | captured playback ticket; undocumented endpoints/CDN | `/api/qq/song/url` | playback and tempo-prefetch modules | Entitlement-dependent | No | Yes | Generic playback resolver only | No direct URL probing/private vkey port | `SECURITY_EXCLUDED` |
| Logout | `server.js`; `desktop/main.js` | clear cookie file and Electron partition | filesystem/Electron | `/api/qq/logout` | user modal | Yes | No | Yes | No provider | Future gateway destroys only that user's encrypted session | `REWRITE_FOR_GATEWAY` |

### QQ conclusion

The donor proves UI and normalization requirements, not an acceptable production
transport. QQ must remain Coming Soon unless an official public/partner API or
SDK is approved, configured, and tested. Capability flags must remain false;
there must be no cookie paste flow in the Chrome edition.

## Qishui Music donor audit

The donor combines:

- official-looking Douyin Open Platform OAuth configuration and two Luna
  OpenAPI calls in `qishui-api.js`;
- a GPL port of a Passport Web QR flow in `qishui-auth-v6.js` and
  `qishui-qr-login.js`;
- bundled web security runtime assets under `qishui-auth-v6/`;
- private Qishui PC/web, Douyin beta SEO, and vehicle endpoints;
- local plaintext token/cookie/config persistence; and
- encrypted audio processing under `qishui-audio-decryptor/`.

| Capability | Mineradio file | Function/Class | Dependencies | Server route | Frontend caller | Auth required | Browser compatible | Server required | Daily Music equivalent | Port strategy | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open Platform OAuth | `qishui-api.js` | `getQishuiOAuthConfig`, `buildQishuiOAuthAuthorizeUrl`, `exchangeQishuiOAuthCode` | `open.douyin.com`; client secret; fs token file | Not exposed in donor route switch | No complete current UI flow | Yes | No secret in browser | Yes | Zero-network Coming Soon | Possible gateway proof-of-concept only after official scope review and credentials | `REWRITE_FOR_GATEWAY` |
| Passport QR create/poll/MFA | `qishui-auth-v6.js`, `qishui-qr-login.js`, `qishui-auth-v6/*` | `QishuiAuthRuntime`, `getQrCode`, `checkQrConnect`, `secondVerify`, cookie persistence | Electron, local HTTP asset server, disabled web security, bundled signing runtime, Passport endpoints | `/api/qishui/login/qrcode`, `/login/check` | `refreshQr`, `pollQishuiQr` | No to begin | No | Yes | Zero-network Coming Soon | Do not ship in Chrome. A backend design requires separate provider/legal/security approval and replacement of Electron signing host | `CHROME_INCOMPATIBLE` |
| Bundled signing runtime | `qishui-auth-v6/bdms.js`, `sdk-glue.js`, React host assets | Injects `a_bogus`/`msToken`; local copy of provider runtime | opaque third-party runtime, Electron hooks | Indirect auth routes | None directly | N/A | No MV3-safe reviewed source | Yes | None | Exclude until distribution rights, integrity, CSP, and supported provider mechanism are established | `SECURITY_EXCLUDED` |
| Session/profile/status | `qishui-api.js` | cookie normalization/fingerprint, `handleQishuiStatus`, `qishuiProfileFromMeData` | plaintext cookie/token files; private `/luna/pc/*` calls | `/api/qishui/status` | `refreshQishuiLoginStatus` | Yes for profile | No | Yes | Coming Soon state only | Per-user encrypted gateway session only after official auth approval | `BLOCKED_BY_PROVIDER` |
| Public/OpenAPI search/feed | `qishui-api.js` | `qishuiPost`, `handleQishuiPublicSearch`, related media/feed helpers | Douyin Luna OpenAPI plus vehicle public endpoints | `/api/qishui/search`, `/feed` | search/home modules | Mixed | Fetch technically possible, secrets/token not | Yes for secret-backed OpenAPI | Coming Soon | Separate official OpenAPI calls from vehicle/private fallbacks; only documented operations may proceed | `EXPERIMENTAL` |
| Private PC search | `qishui-api.js` | `handleQishuiPcSearch`, `qishuiWebRequestJson` | Qishui PC cookie and private `/luna/pc/*` API | `/api/qishui/search` | search module | Yes | No | Yes | None | Do not port | `SECURITY_EXCLUDED` |
| Library/playlists/liked/recent | `qishui-api.js` | `fetchQishuiWebLibrary`, `handleQishuiUserPlaylists`, `handleQishuiPlaylistTracks` | private PC/web endpoints and cookie | playlist routes | playlist panel/shelf | Yes | No | Yes | Generic target model only | Require official documented account capability | `BLOCKED_BY_PROVIDER` |
| Likes/playlist writes/album collection/comments | `qishui-api.js` | `handleQishuiSet*`, add-song, comment functions | private PC endpoints and cookie | Qishui write routes | track actions/playlist detail | Yes | No | Yes | No remote write contract | Do not port | `SECURITY_EXCLUDED` |
| Lyrics | `qishui-api.js` | `handleQishuiLyric`, SEO/private/public fallbacks | beta SEO, private PC, vehicle endpoints | `/api/qishui/lyric` | lyric route selector | Mixed | No acceptable source established | Yes | Existing lyric resolver | No scraping/private endpoint. Only authorized provider lyric API may become a resolver source | `SECURITY_EXCLUDED` |
| Entitlement | `qishui-api.js` | membership extraction, cache/grace, stream tier checks | private payload inference | status/playback responses | account/quality UI | Yes | Pure state model portable; evidence source is not | Yes | Boolean capability model only | Adapt fail-closed `unknown/verified/tier` concepts, not field scraping | `DIRECT_ADAPT` |
| Direct playback | `qishui-api.js` | `fetchQishuiPcTrackV2`, player info, `handleQishuiSongUrl` | private PC metadata/player URLs, cookie | `/api/qishui/song/url` | playback module | Yes | No | Yes | No Qishui playback | Do not port | `SECURITY_EXCLUDED` |
| Audio decryption | `qishui-audio-decryptor/*`; `server.js` audio proxy | `TrackDecryptor`, `decryptSpadeA`, AES-CTR sample decrypt, `enca` to `mp4a` rewrite | Node crypto/Buffer; provider key material | `/api/audio` proxy path | playback via returned URL fragment | Yes | No | Yes | None | Exclude regardless of current entitlement checks; use only an official provider player/SDK in the future | `SECURITY_EXCLUDED` |
| Logout | `qishui-qr-login.js`, `qishui-auth-v6.js`, `qishui-api.js` | clear Electron partition, cookie, token, files/caches | Electron/fs | `/api/qishui/logout` | user modal | Yes | No | Yes | Coming Soon | Future gateway must revoke/delete only the current user's encrypted provider state | `REWRITE_FOR_GATEWAY` |

### Qishui conclusion

Qishui remains zero-network/Coming Soon in Daily Music. Before that changes, an
approved design must identify the exact documented official capability, account
requirements, scopes, redirect model, production terms, and test account. The
donor's PC/web/vehicle endpoints, signing bundle, cookie persistence, and audio
decryption do not meet the approved Chrome release boundary.

## Spotify donor audit

`spotify-api.js` uses the official Accounts service and Web API. It implements
PKCE for user authorization, optional client credentials for public metadata,
refresh, profile, search, playlists, liked/library actions, album detail, and
playlist writes. `desktop/main.js` owns the PKCE verifier/state and an HTTP
callback server at `127.0.0.1:43879`; tokens are stored in
`.spotify-token.json`.

The donor correctly does not fabricate an MP3 URL: `handleSpotifySongUrl`
returns `playable: false`, and `handleSpotifyLyric` reports no provider lyrics.

| Capability | Mineradio file | Function/Class | Dependencies | Server route | Frontend caller | Auth required | Browser compatible | Server required | Daily Music equivalent | Port strategy | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PKCE login | `spotify-api.js`; `desktop/main.js` | `buildSpotifyOAuthAuthorizeUrl`, `exchangeSpotifyOAuthCode`, `createSpotifyPkcePair`, state validation | Official Accounts API; Electron window; localhost callback | IPC, not server route; `/api/spotify/config` only saves client ID | `openSpotifyWebLogin`, config UI | No to begin | PKCE yes; Electron/localhost flow no | Not inherently | No Spotify provider | Implement MV3 identity-tab/redirect flow with PKCE; never embed client secret | `REWRITE_FOR_GATEWAY` |
| Token refresh/session | `spotify-api.js` | `readStoredSpotifyToken`, `saveSpotifyOAuthToken`, `refreshSpotifyUserToken` | fs JSON token file; official token endpoint | `/api/spotify/status`, `/logout` | status/logout modules | Yes | Logic yes; disk store no | Optional | No provider | Use per-user encrypted gateway state or carefully scoped extension storage design approved in spec | `REWRITE_FOR_GATEWAY` |
| Profile/product | `spotify-api.js` | `getSpotifyProfile`, `normalizeSpotifyProfile`, `handleSpotifyStatus` | Official `GET /me` | `/api/spotify/status` | `refreshSpotifyLoginStatus` | Yes | Yes with OAuth token | No if browser-held PKCE; gateway preferred for isolation | Generic account model | Adapt normalization and explicit Premium/product state | `DIRECT_ADAPT` |
| Search | `spotify-api.js` | `handleSpotifySearch`, `mapSpotifyTrack`, cache/dedupe | Official `GET /search` | `/api/spotify/search` | search module | Yes under current platform rules | Yes | Optional | Generic track model | Adapt to provider contract; paginate at current official limit | `DIRECT_ADAPT` |
| Recommendations | `spotify-api.js` | `handleSpotifyRecommendations` | Official `/me/top/tracks`, `/me/tracks` | `/api/spotify/recommendations` | home dashboard | Yes, scope-dependent | Yes | Optional | Recommendations capability exists | Defer until base provider is verified | `NOT_REQUIRED` |
| User playlists/liked tracks | `spotify-api.js` | `handleSpotifyUserPlaylists`, `handleSpotifyPlaylistTracks`, liked virtual playlist | Official `/me/playlists`, `/me/tracks`, playlist items | user playlist/track routes | playlist panel/shelf | Yes | Yes | Optional | Generic playlist model | Adapt paging and normalized IDs; revalidate endpoint/scopes against current official API | `DIRECT_ADAPT` |
| Album metadata | `spotify-api.js` | `handleSpotifyAlbumDetail` | Official album endpoints | `/api/spotify/album/detail` | track detail module | Yes | Yes | Optional | Album type not yet normalized | Add only after core Track/Album models and tests | `DIRECT_ADAPT` |
| Library contains/save | `spotify-api.js` | `handleSpotifyLibraryCheck`, `handleSpotifyLibrarySet` | Official library API; donor already uses `/me/library` forms | like/album/collect routes | track and playlist actions | Yes, read/modify scopes | Yes | Optional | No write interface yet | Add explicit library capabilities and current official URI-based endpoints | `DIRECT_ADAPT` |
| Playlist create/add item | `spotify-api.js` | `handleSpotifyCreatePlaylist`, `handleSpotifyPlaylistAddSong` | Official playlist API | `/api/spotify/playlist/create`, `/add-song` | collect modal/actions | Yes, modify scopes | Yes | Optional | No write interface yet | Add only after minimum-scope design; provider failures cannot mutate local playlists | `DIRECT_ADAPT` |
| Lyrics | `spotify-api.js` | `handleSpotifyLyric` returns empty | None | `/api/spotify/lyric` | lyric selector | N/A | Yes | No | Daily Music caption/lyrics resolver | Keep capability false; do not scrape lyric sites | `BLOCKED_BY_PROVIDER` |
| MP3/direct URL | `spotify-api.js` | `handleSpotifySongUrl` returns unavailable | None | `/api/spotify/song/url` | playback module/source fallback | N/A | N/A | No | Typed playback boundary needed | Preserve false; never convert Spotify into a generic audio URL source | `BLOCKED_BY_PROVIDER` |
| Web Playback SDK/Connect | Not implemented in donor | None | Official remote SDK/API, Premium and policy constraints | None | None | Yes; Premium for browser player | Potentially, subject to MV3 CSP and provider policy | Depends on chosen official player model | No equivalent | Separate design. The current app's synchronized visuals may conflict with Spotify policy, so do not implement until legal/product review | `BLOCKED_BY_PROVIDER` |
| Logout | `spotify-api.js`; `desktop/main.js` | delete token file and clear Electron partition | fs/Electron | `/api/spotify/logout` | user modal | Yes | No as written | Optional | No provider | Delete/revoke only the current user's state; preserve Local Music | `REWRITE_FOR_GATEWAY` |

### Current official Spotify constraints affecting the design

- Authorization Code with PKCE is the documented choice for browser/desktop
  applications that cannot protect a client secret.
- Redirect URIs must exactly match an allowlisted URI.
- The February 2026 API changes use URI-based library operations and renamed
  playlist item operations; all donor endpoints must be contract-tested against
  the current API rather than copied blindly.
- Web Playback SDK playback requires Premium.
- Spotify's current playback documentation includes restrictions on commercial
  streaming and synchronizing Spotify recordings with visual media. Because
  Daily Music is a visual music player, embedded Spotify streaming is a product
  and legal design gate, not merely an engineering task.

Official references:

- <https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow>
- <https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide>
- <https://developer.spotify.com/documentation/web-playback-sdk/reference>

## Additional discovered provider: Kugou

`kugou-api.js` and `server.js` implement search, captured-cookie login/profile,
VIP inference, playlists, liked-track writes, lyrics, recommendations, direct
playback, and quality probing. The implementation contains hard-coded signing
salts and app identifiers, uses undocumented gateway/mobile/web routes, and even
starts with two plaintext HTTP endpoints. Electron/manual-cookie login persists
`.kugou-cookie`.

| Capability group | Donor locations | Decision | Status |
| --- | --- | --- | --- |
| Login/session/profile/VIP | `kugou-api.js`; cookie routes in `server.js`; account UI | No raw-cookie or inferred-entitlement port | `SECURITY_EXCLUDED` |
| Search/catalogue/lyrics/playlists | `kugou-api.js`; shared frontend callers | No documented official contract established | `BLOCKED_BY_PROVIDER` |
| Playback/signing/quality | `kugou-api.js` hard-coded salts and private routes | Do not port | `SECURITY_EXCLUDED` |
| Daily Music provider stage | None in the approved sequence; UI currently shows disabled Coming Soon | Keep disabled | `NOT_REQUIRED` |

## Persistence and multi-user isolation findings

The donor uses process-global provider state and one file per provider:

- `.cookie`
- `.qq-cookie`
- `.kugou-cookie`
- `.qishui-cookie`
- `.qishui-token`
- `.qishui-oauth.json`
- `.qishui-qr-login.json`
- `.spotify-credentials.json`
- `.spotify-token.json`

These files are ignored by Git and migrated into Electron `userData`, but they
are still a single local desktop user's plaintext state. They cannot be reused
in a hosted multi-user gateway. Each remote provider needs:

1. an opaque Daily Music browser session cookie;
2. a provider-specific, server-side encrypted state record;
3. a record key scoped to Daily Music session plus provider ID;
4. no provider token/cookie returned to the extension;
5. provider-specific CSRF, rate-limit, validation, and logout deletion; and
6. no process-global cookie or token cache shared across users.

## Dependency and Chrome compatibility findings

| Dependency/primitive | Donor use | Chrome decision |
| --- | --- | --- |
| `electron` BrowserWindow/session/IPC | NetEase and QQ embedded login; Qishui signing/MFA; Spotify OAuth window | `CHROME_INCOMPATIBLE`; replace with browser identity/tab redirect or gateway flow. |
| `fs`, `path`, plaintext JSON/cookie files | All remote provider persistence | `CHROME_INCOMPATIBLE`; server-side encrypted or explicitly approved browser state only. |
| `http.createServer` localhost callbacks/assets | Spotify callback and Qishui signing assets | `CHROME_INCOMPATIBLE`. |
| Node `crypto`, `Buffer`, `https` | Signing, hashes, requests, decryption | Server-side for secrets/signing; Web Crypto is acceptable only for public PKCE/state. |
| `NeteaseCloudMusicApi` | Donor NetEase transport | Legacy/private transport; do not add to Daily Music gateway. |
| `qrcode` | QR data URLs | Already available in the verified NetEase gateway dependency closure; server-generated QR is acceptable. |
| Qishui security runtime assets | Passport request signing | `SECURITY_EXCLUDED` pending rights/CSP/integrity/provider review. |
| Qishui decryptor | AES-CTR content decryption | `SECURITY_EXCLUDED`. |

## Donor tests and what they prove

The donor includes relevant tests:

- `tests/provider-entitlement-boundary.test.js`
- `tests/platform-account-sync-guard.test.js`
- `tests/playback-source-fallback-transaction.test.js`
- `tests/qq-vip-entitlement.test.js`
- `tests/qishui-entitlement-cache.test.js`
- `tests/qishui-passport-qr-login.test.js`
- `tests/qishui-passport-live-smoke.js`
- `tests/qishui-provider-distribution.test.js`
- `tests/qishui-tier-rights.test.js`
- `tests/qishui-local-official-merge.test.js`
- `tests/spotify-api-resilience.test.js`
- `tests/kugou-vip-hardening.test.js`

They are valuable behavior references for fail-closed entitlements, stale cache
handling, response normalization, and provider failure isolation. They do not
turn undocumented endpoints into approved provider APIs and do not establish
Chrome/Web Store compatibility.

## License and redistribution findings

1. Both repositories declare `GPL-3.0-only`, so adapted GPL donor code can be
   compatible with the Daily Music source distribution if modification notices,
   source availability, the license, and all applicable notices are preserved.
2. The donor `NOTICE.md` and `docs/THIRD_PARTY_PORTS.md` attribute the Qishui QR
   flow to `Wx2yZx/Mineradio-Qishui-QR-Login` revision
   `aaadaab7d011714f94fbe45b382ba8dcc7cf17b9`, also GPL-3.0-only.
3. The same notice says the bundled ByteDance/Qishui web security runtime remains
   the property of its rights holders. GPL compatibility of the wrapper does not
   establish permission to redistribute those opaque runtime files in a Chrome
   extension or gateway. They are excluded.
4. Provider artwork/metadata have separate service terms. Spotify content must
   retain provider attribution and comply with Spotify platform policy; it is
   not covered merely because the client code is GPL.
5. Any future direct adaptation must update Daily Music's `NOTICE.md`, source
   archive, release notes, and third-party dependency inventory.

## Rejected donor code

The following must not be copied into Daily Music:

- donor NetEase `NeteaseCloudMusicApi` transport, cookie files, embedded login,
  private song URL resolution, and source-match playback fallback;
- QQ cookie capture/manual paste, `musicu.fcg` signing, private catalogue/library
  routes, VIP probes, vkey/CDN probing, and direct audio URL resolution;
- Qishui private `/luna/pc/*`, vehicle, or beta SEO routes;
- the Qishui Electron signing host, bundled security runtime, disabled web
  security, local auth partition, and plaintext session files;
- all Qishui encrypted audio/key recovery and AES-CTR decryption code;
- Spotify disk tokens, client-secret input/storage, Electron login window, and
  localhost callback server;
- Kugou cookie capture, hard-coded salts, private gateway calls, and playback;
- the donor's process-global provider cookies and frontend provider globals.

## Adaptable donor behavior

The following may be independently adapted behind tests:

- provider-qualified IDs and normalized source metadata;
- provider capability descriptors and fail-closed entitlement states;
- concurrent provider search with independent errors and deterministic merge;
- playlist paging and stable provider-qualified playlist keys;
- source-aware queue records that continue through the existing Daily Music
  audio graph and all nine visual presets;
- capability-driven like/playlist/login controls;
- Spotify PKCE, state validation, metadata normalization, and official Web API
  response mapping, updated for the current API contract; and
- no-direct-playback/no-lyrics states for providers that do not supply them.

## Required design gate before implementation

The next design must resolve these questions explicitly:

1. How the registry exposes multiple available providers without changing Local
   Music as the active offline library/player.
2. The normalized Account, Artist, Album, Lyrics, PlaybackSource, SearchPage,
   ProviderError, auth-state, and entitlement-state shapes.
3. Which capabilities are read, write, playback, authentication, server, and
   Premium-gated rather than one flat boolean list.
4. A generic MV3-to-gateway message protocol with strict per-provider operation
   allowlists and optional host permissions.
5. Per-provider encrypted multi-user sessions, CSRF, redaction, rate limits,
   logout, and account deletion behavior.
6. Search concurrency, result provenance/deduplication, partial failure display,
   and pagination.
7. The separation between local playlists and online provider libraries.
8. Typed playback modes: local URL, short-lived authorized URL, provider SDK,
   remote control, or unavailable.
9. Spotify visualizer/policy compatibility before any streaming SDK work.
10. A versioning and rollout plan that keeps QQ and Qishui disabled unless real
    official mechanisms are approved and tested.

No provider implementation should begin until this design is reviewed and
approved. The audit itself makes no claim that QQ or Qishui can ship, or that
Spotify playback can legally or technically drive Daily Music's visual engine.
