# Daily Music federated provider design

Date: 2026-08-26  
Status: design approval required before provider runtime implementation  
Authoritative product baseline: Daily Music 1.5.2 at
`e0dd4180ea4df2b9c73b437ce7da94c05989ae3`  
Donor audit baseline: `docs/mineradio-provider-audit.md` at
`ea4d8ec7f878899d21d7123839284379fb62155c`

## Decision summary

Daily Music should use a **federated hybrid provider architecture**:

1. one normalized provider contract and registry inside the Chrome extension;
2. the existing Local provider as the always-available, default library and
   playback source;
3. one narrowly scoped HTTPS service per remote provider when server-side
   session or credential handling is required;
4. the existing NetEase gateway preserved as-is behind a generic extension
   transport adapter;
5. Spotify added initially as an official metadata/library provider only, after
   OAuth application setup and design approval;
6. QQ Music and Qishui Music kept as truthful, zero-capability Coming Soon
   providers until an official, approved consumer integration is available;
7. no shared multi-provider cookie jar, token store, unrestricted proxy, remote
   executable code, or provider-specific visualizer.

This changes the integration seams, not the player. Local playback, the queue,
lyrics/captions, all nine original visuals, the 33 customization controls, User
FX Archive, bilingual runtime, Google Sync, tombstones, and import selection
remain authoritative.

## Goals

- Allow Local, NetEase, QQ, Qishui, and Spotify to be represented at the same
  time without pretending they have equal capabilities.
- Isolate provider failures, sessions, permissions, configuration, and storage.
- Normalize account, catalogue, library, lyric, and playback data without
  translating or rewriting user/provider content.
- Preserve Daily Music's existing player and audio graph for legitimate media
  sources that can enter that graph.
- Make search and library views provider-aware and resilient to partial failure.
- Keep generated `chrome-extension/` non-authoritative.
- Produce an auditable migration map for every donor idea actually adapted.

## Non-goals

- Replacing the verified NetEase gateway or enabling unverified NetEase
  capabilities.
- Capturing provider cookies, accepting pasted cookies, or using private web or
  mobile endpoints.
- Implementing Qishui request signing, private Passport QR flows, encrypted
  audio recovery, or decryption.
- Implementing QQ signed `musicu.fcg`, vkey/CDN playback, cookie login, or VIP
  probes.
- Turning Spotify into an MP3 source or shipping Spotify playback in the first
  Spotify stage.
- Merging remote library records into local playlist persistence without an
  explicit, separately designed copy operation.
- Uploading provider data, artwork, lyrics, or audio through Google Sync.

## Protected invariants

1. Local Music initializes and works offline without any remote login, gateway,
   optional host permission, or Google account.
2. Activating or inspecting a remote provider never deactivates Local Music.
3. Startup and session restoration never autoplay.
4. Provider login, logout, search, language changes, and provider failure never
   reset playback position, the queue, selected visual, customization, User FX,
   captions, or lyrics.
5. Provider records use stable source-qualified IDs. User-visible titles,
   artists, albums, playlist names, filenames, lyrics, and custom preset names
   are never translated.
6. Capability flags describe production behavior proved end to end. Source
   presence or a successful build is not capability proof.
7. Qishui performs zero network activity until a later approved official
   integration is configured.
8. The extension stores no provider access token, refresh token, raw cookie,
   signing key, AppSecret, private key, or provider session file.
9. The Manifest V3 extension loads executable code only from the package under
   the existing strict CSP.

## Considered approaches

### A. Expand the NetEase gateway into one multi-provider service

One Vercel application would expose NetEase, QQ, Qishui, and Spotify routes and
store all sessions.

Advantages:

- one deployment and one optional origin;
- shared HTTP, CORS, and rate-limit utilities.

Rejected because:

- it couples new, unverified providers to the production NetEase checkpoint;
- a deployment or storage regression has a multi-provider blast radius;
- secrets, provider terms, session lifetimes, callback rules, and dependencies
  differ materially;
- it encourages a global provider session abstraction even though NetEase CLI
  state and Spotify OAuth tokens have different security models.

Shared utilities may be extracted later only when proven identical; services
remain separately deployed and independently reversible.

### B. Connect the Chrome extension directly to provider APIs

The extension would use browser OAuth and call each public API itself.

Advantages:

- fewer deployed components;
- lower latency for simple metadata reads.

Rejected as the general architecture because:

- refresh tokens and provider session state would live in the extension;
- some providers require server-only credentials, signing, or durable state;
- optional host permissions would grow around provider domains;
- MV3 service-worker suspension complicates refresh and transaction recovery;
- providers would expose inconsistent security and error behavior to the UI.

Direct browser access can be approved for a provider only when its official
contract is explicitly designed for public clients and does not undermine the
common session boundary.

### C. Federated provider services behind one extension contract

The extension uses a provider-neutral registry and a fixed-operation background
dispatcher. Each configured remote provider has one exact optional HTTPS
gateway origin and its own deployment, session namespace, credentials, CORS,
rate limits, and logout behavior.

Advantages:

- preserves the working NetEase service unchanged;
- confines provider credentials and durable tokens to that provider's service;
- allows per-provider rollback, testing, permissions, and capability flags;
- keeps Local Music independent;
- avoids an unrestricted proxy and avoids shared account state.

Cost:

- more deployments and provider-specific contract tests;
- common gateway behavior must be tested rather than assumed.

**Selected: approach C.** It is the smallest architecture that preserves the
verified NetEase boundary while supporting official providers with materially
different authentication and playback mechanisms.

## System shape

```text
Daily Music UI
  |-- Local library (always available, IndexedDB/file handles)
  |-- Provider registry (descriptors, state, capabilities)
  |-- Unified search/library controllers
  `-- Existing queue / lyrics / captions / visual engine
          ^
          | normalized records and typed PlaybackSource
          |
Chrome provider transport
  |-- fixed operation allowlist
  |-- exact optional host permission per configured provider
  |-- chrome.identity OAuth window where applicable
  `-- no tokens exposed to the page
          |
          +-- Existing NetEase gateway (unchanged authority)
          `-- Future Spotify gateway (isolated service)

QQ Music: disabled descriptor, no origin, no network
Qishui Music: disabled descriptor, no origin, no network
```

## Extension layers and ownership

| Layer | Authoritative files | Responsibility |
| --- | --- | --- |
| Normalized records | `chrome-extension-src/providers/models.js` | Stable IDs, capabilities, accounts, artists, albums, tracks, playlists, lyrics, search pages, playback sources, and errors. |
| Provider lifecycle | `chrome-extension-src/providers/music-provider.js` | Registration, initialization, subscriptions, descriptor lookup, and concurrent provider availability. Local remains the default library. |
| Implementations | `chrome-extension-src/providers/*-music-provider.js` | Provider-specific state and mapping only; no direct network calls. |
| Page-to-worker client | `chrome-extension-src/providers/gateway-client.js` | Provider-scoped messages, permission request, fixed operation calls, and OAuth flow request. |
| Worker dispatcher | `chrome-extension-src/background.js` plus new `chrome-extension-src/providers/background-provider-routes.js` | Validate provider/operation/parameters, enforce exact configured origins, fetch with credentials, protect CSRF, launch OAuth, and return redacted envelopes. |
| Player adapter | `chrome-extension-src/provider-integration.js` | Convert a typed playback source into existing queue/player behavior without creating a visual/audio graph. |
| Search/library | new `chrome-extension-src/providers/provider-search.js` and `provider-library.js` | Concurrent query aggregation, partial failure, paging, and separated local/remote library views. |
| Account/search UI | `chrome-extension-src/provider-ui.js` | Capability-driven, bilingual UI with provider content left unchanged. |
| Lyrics | `chrome-extension-src/lyrics/runtime.js` and `lyrics-resolver.js` | Feed authorized provider lyrics into the existing priority resolver; never sync them to Drive. |
| Build | `scripts/build-chrome-extension.js` | Generate provider config, exact permissions, script order, build checks, and `chrome-extension/`. |

The existing NetEase gateway stays under `netease-gateway/`. A Spotify service,
if approved, is added in a separate top-level `spotify-gateway/` directory and
deployed as a separate Vercel project. It does not import NetEase CLI state.

## Normalized data contracts

The current boolean keys remain accepted so 1.5.2 providers keep working. New
records add detail without making unsupported fields mandatory.

### ProviderCapabilities

```text
authentication       existing compatibility flag
profile              existing compatibility flag
search               existing compatibility flag
playlists            existing compatibility flag
playlistDetails      existing compatibility flag
likedSongs           existing compatibility flag
lyrics               existing compatibility flag
trackMetadata        existing compatibility flag
playback             existing compatibility flag

canLogin
canSearch
canLoadProfile
canLoadLibrary
canLoadPlaylists
canLoadLikedSongs
canLoadLyrics
canResolvePlayback
canControlRemotePlayback
requiresPremium
requiresServer
supportsQrLogin
supportsOAuth
```

Compatibility aliases are derived in one place. A provider cannot advertise
`playback` merely because metadata contains a URL-like field.

### Common records

- `ProviderAccount`: `providerId`, opaque `id`, display name, avatar URL,
  authenticated state, and optional entitlement summary.
- `Artist`: source-qualified `id`, `providerId`, provider artist ID, name,
  artwork, and immutable source metadata.
- `Album`: source-qualified `id`, provider album ID, title, artists, artwork,
  release information when available, and immutable source metadata.
- `Track`: source-qualified `id`, provider track ID, `name` plus canonical
  `title`, artist text plus normalized artists, album, duration milliseconds,
  artwork, explicit flag, ISRC, availability flags, restriction, and immutable
  source metadata.
- `Playlist`: source-qualified `id`, provider playlist ID, name, description,
  artwork, track count, owner, and editability.
- `Lyrics`: provider ID, track ID, plain/timed payload, format, provenance,
  confidence when aligned, and synchronization flag.
- `SearchPage`: provider ID, search kind, normalized items, offset/cursor,
  total when known, `hasMore`, and a provider error only for that section.
- `PlaybackSource`: mode, provider and track identity, availability,
  entitlement/restriction, expiry, and mode-specific data.

Missing provider data remains empty or unknown. The normalizer does not invent
artists, albums, timestamps, entitlement, or playback availability.

### PlaybackSource modes

| Mode | Meaning | Daily Music handling |
| --- | --- | --- |
| `local-object-url` | User-authorized local file | Existing `<audio>` and Web Audio graph. |
| `authorized-url` | Provider-authorized expiring media URL | Existing player only after capability and entitlement checks. URL is memory-only and not synced. |
| `provider-sdk` | Official provider-owned player | Separate control adapter; never claim analyser-driven visuals unless PCM legitimately enters the existing graph. |
| `remote-control` | Control another provider device | Queue/control metadata only; no claim of local audio-reactive visualization. |
| `unavailable` | Metadata is visible but playback is not legitimate/available | Disable play and show normalized reason. |

## Provider contract

Providers expose only methods they can support; registry fallbacks reject with a
stable `CAPABILITY_UNAVAILABLE` error.

```text
initialize()
getCapabilities()
getState()
subscribe(listener)

getAuthStatus()
beginLogin(options)
pollLogin(handle)
logout()
getProfile()

search(query, options)
getTrack(id)
getAlbum(id)
getArtist(id)
getPlaylists(options)
getPlaylist(id, options)
getLikedSongs(options)
getLyrics(track)
resolvePlayback(track, options)
```

The current `login()` and `play()` names remain compatibility adapters during
migration. Providers are not required to support every method.

## Registry and lifecycle

- `local` initializes first and remains `defaultLibraryProviderId`.
- Remote providers initialize independently with `Promise.allSettled`; failure
  becomes provider state, not application failure.
- `activeMusicProvider` is retained temporarily for desktop/source compatibility
  but no longer represents all available providers.
- New registry state contains `defaultLibraryProviderId`, `availableProviderIds`,
  provider descriptors, and per-provider state snapshots.
- Selecting an account/provider card changes only that view. It does not rebuild
  the player or switch Local Music off.
- Logout destroys only that provider session and cached provider records. It
  does not clear the queue, local library, Google state, or another provider.

## Chrome transport and permissions

Build configuration generates a frozen provider map:

```text
providerId -> enabled, gatewayUrl, gatewayOrigin, optionalOriginPattern,
              authMode, public capability hint
```

The page sends `provider:request` with `providerId`, a known `operation`, and
validated parameters. The worker selects a code-defined descriptor; callers
cannot supply URLs, methods, headers, credentials, or response transforms.

- No configured remote providers: no remote optional host permissions.
- NetEase configured: its current exact optional origin remains.
- Spotify configured later: add exactly the Spotify gateway origin as a second
  optional host pattern.
- Permission is requested from a user action for the selected provider only.
- Revocation or denial affects only that provider.
- Provider API domains are contacted by the provider gateway, not by the
  extension.
- The existing CSP remains `script-src 'self' 'wasm-unsafe-eval'; object-src
  'self'`; no remote provider SDK is admitted in this design.

Chrome's official Identity API supplies
`https://<extension-id>.chromiumapp.org/*` redirect URLs and closes an
interactive `launchWebAuthFlow` window only when the provider returns to that
URL. Interactive auth begins only from an explained user action.

## Session and service security

Each remote service uses a provider-specific, opaque `Secure`, `HttpOnly`,
`SameSite=None` host cookie and server-side encrypted session material.

- Session storage keys include provider plus a cryptographically random session
  identifier.
- CORS allows the exact production `chrome-extension://<id>` origin and approved
  development origins only.
- The service validates the Chrome origin attestation header and rejects browser
  origins not on the allowlist.
- State-changing requests require a per-session CSRF token retained only in the
  service worker.
- Login state/PKCE verifier has a short expiry and one-time use.
- Tokens and provider responses are redacted from errors/logs.
- Responses carrying user state use `Cache-Control: no-store`.
- Logout revokes upstream tokens when supported, deletes encrypted server state,
  invalidates the provider cookie, and clears only that provider's worker CSRF.
- Rate limits are per operation and session/installation, not global user data.

No provider account data enters Google `appDataFolder`. Local settings synced by
Google continue to use the existing allowlist and exclusions.

## Authentication flows

### NetEase

The existing official CLI QR start/poll/logout flow remains unchanged. The only
runtime migration is from the hard-coded `netease:request` page message to the
generic provider transport, with compatibility tests proving identical routes,
cookies, CSRF, QR state, session restoration, logout, and capability flags.

### Spotify metadata/library stage

The Spotify stage uses only official authorization and Web API operations.

1. The user selects Spotify and chooses Connect.
2. The extension requests only the exact Spotify gateway optional origin.
3. The worker gets `chrome.identity.getRedirectURL('spotify')`.
4. The gateway creates a short-lived OAuth transaction containing a random
   state and PKCE verifier, then returns the official Spotify authorization URL.
5. The worker opens that URL with interactive `launchWebAuthFlow`.
6. Chrome returns the final callback URL to the worker. The page never receives
   the authorization code.
7. The worker sends code/state to the Spotify gateway over the existing opaque
   browser session.
8. The gateway validates state, redirect URI, one-time use, and expiry; exchanges
   the code using the PKCE verifier; encrypts tokens server-side; and returns a
   normalized signed-in state.
9. Refresh happens only in the Spotify service. Logout revokes when supported
   and deletes all stored Spotify state.

The Spotify client ID is public configuration; no client secret is put in the
extension. A server-held secret is not needed for the PKCE design. The proposed
read-only scope ceiling is `user-read-private`, `user-library-read`,
`playlist-read-private`, and `playlist-read-collaborative`. The implementation
must remove any scope that its verified endpoint set does not require. It must
not request email, playback, streaming, follow, or write scopes.

Spotify playback stays `unavailable` in this stage. Spotify's current policy
prohibits synchronizing sound recordings with visual media, while Daily Music is
an audio-reactive visual application. The Web Playback SDK also has Premium and
commercial-use conditions. Playback requires separate product/legal approval,
an explicit design, and real account verification; metadata support must not
silently expand into playback.

### QQ Music

Status remains `BLOCKED_BY_PROVIDER`. The provider descriptor and normalized
state may exist, but capabilities are false, no gateway origin is configured,
no optional permission is requested, and all operations fail before network
access. Cookie capture, pasted cookies, private endpoints, signing salts, vkeys,
VIP probes, and direct playback from the donor are excluded.

### Qishui Music

Status remains `BLOCKED_BY_PROVIDER` and `networkEnabled: false`. No donor
Passport signing bundle, private API route, encrypted media key handling, or
audio decryption is included. An official future path needs a new approved
capability audit before any origin or request descriptor is added.

## Search design

Search offers `All`, `Local`, and each configured/search-capable provider. A
Coming Soon provider is not queried.

- trim and validate the query once;
- call selected providers independently with per-provider abort timeouts;
- use `Promise.allSettled` for `All`;
- preserve provider sections and source-qualified IDs;
- deduplicate only identical provider IDs, never cross-provider content based
  solely on title/artist;
- preserve provider paging/cursors independently;
- show a normalized partial error inside the failed provider section;
- never let one provider rejection erase successful results;
- never translate result content.

Search does not promise playback. Every result displays its provider and
playback availability.

## Library and playlist design

- Local library and local playlists remain the default, persistent collection.
- Remote liked tracks, saved albums, and playlists are provider-scoped views.
- Remote paging state is memory/session cache only unless a provider permits a
  documented short-lived metadata cache.
- Remote records are not inserted into local IndexedDB playlists merely by
  viewing or queuing them.
- A future explicit “copy metadata to local playlist” feature would need its own
  UX, persistence, licensing, and stale/unavailable behavior; it is not part of
  this design.
- Provider logout drops that provider's cached account/library view without
  deleting Local Music.

## Playback, queue, lyrics, captions, and visuals

`provider-integration.js` accepts a normalized `PlaybackSource`.

- `local-object-url` and legitimate `authorized-url` update the existing queue
  track and call the existing `playQueueAt` path.
- `provider-sdk` and `remote-control` require a future adapter with control and
  state synchronization tests; they do not imitate an audio URL.
- `unavailable` never starts playback and produces a bilingual provider reason.
- Playback resolution happens at play time so expiring URLs are not persisted.
- Failure leaves the current song, playback position, queue, and visual state
  unchanged.

Authorized provider lyrics enter the existing resolver after embedded,
sidecar, user-saved, and valid timed lyrics. Provider-fetched lyrics and any
artwork/media remain excluded from Google Sync. Caption generation is limited
to audio legitimately present in the existing local audio graph. No provider
playback mode is declared visual-compatible without real PCM/analyser QA.

## UI and i18n

- Account/provider cards are built from descriptors, not hard-coded provider
  action branches.
- UI labels, statuses, capability reasons, toasts, loading states, and errors use
  the central English/Simplified Chinese dictionaries.
- Provider/user content is assigned with `textContent` and never translated.
- Live language switching rerenders only provider UI text; provider instances,
  queue, audio element, lyrics/captions state, selected visual, and customization
  objects are retained.
- Coming Soon cards state why a provider is unavailable; they do not display a
  login button or cause a network request.
- Local Music is visibly available without any account.

## Error contract

Provider errors normalize to these user-safe codes where applicable:

```text
NOT_LOGGED_IN
SESSION_EXPIRED
QR_EXPIRED
AUTH_FAILED
PROVIDER_UNAVAILABLE
RATE_LIMITED
TRACK_UNAVAILABLE
PREMIUM_REQUIRED
VIP_REQUIRED
REGION_UNAVAILABLE
PLAYBACK_UNSUPPORTED
NETWORK_TIMEOUT
CAPABILITY_UNAVAILABLE
PERMISSION_REQUIRED
PERMISSION_DENIED
GATEWAY_NOT_CONFIGURED
```

Errors include `providerId`, `operation`, `retryable`, and an optional safe retry
time. They never include provider cookies, tokens, upstream bodies, stack traces,
or user secrets.

## Provider matrix at the design checkpoint

| Capability | Local | NetEase | QQ | Qishui | Spotify |
| --- | --- | --- | --- | --- | --- |
| Login | Not required | `WORKING` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Profile | Local state only | `NOT_SUPPORTED` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Search | `WORKING` | `NOT_SUPPORTED` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Playlists | `WORKING` | `NOT_SUPPORTED` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Liked songs | Local library | `NOT_SUPPORTED` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Lyrics | Embedded/sidecar/caption resolver | `NOT_SUPPORTED` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Playback | `WORKING` | `NOT_SUPPORTED` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Session restore | Not required | `WORKING` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |
| Logout | Not required | `WORKING` | `BLOCKED_BY_PROVIDER` | `BLOCKED_BY_PROVIDER` | `NOT_SUPPORTED` |

The matrix changes only after fresh automated, browser, account, and production
evidence for the individual capability.

## Rollout order and reason for changing the requested order

The donor brief preferred QQ, Qishui, then Spotify after the abstraction. The
audit established that QQ and Qishui have no approved production transport in
the donor, whereas Spotify has an official metadata/library API. Implementing
QQ or Qishui network stages first would require excluded private interfaces.

The safe order is therefore:

1. provider models, registry, transport, and migration map;
2. NetEase compatibility migration and full 1.5.2 regression;
3. unified account/search/library UI using Local and truthful provider states;
4. QQ readiness checkpoint: disabled, tested, no network;
5. Qishui readiness checkpoint: disabled, tested, zero network;
6. Spotify official OAuth plus read-only profile/search/library, after user
   supplies/approves the unavoidable Spotify developer application settings;
7. additional NetEase capabilities one at a time only if its official pinned
   interface proves them;
8. final security, licensing, real-audio Chromium, production, and package QA.

This preserves the named provider sequence as separate checkpoints while not
shipping prohibited or unverifiable transports.

## License and provenance

Both baselines are GPL-3.0-only. `docs/mineradio-migration-map.md` is created
before adaptation and updated for every reused algorithm or UI behavior with
source file/function, changes, dependencies, attribution, tests, and decision.
No excluded transport or opaque security bundle is copied merely because the
licenses are compatible. `NOTICE`, `chrome-extension-src/NOTICE.md`, and
`docs/THIRD_PARTY_PORTS.md` are updated when actual adaptation requires it.

## Acceptance gates

### Architecture foundation

- Provider contract tests cover old compatibility and new fields.
- Local remains first/default and fully offline.
- NetEase login/session/logout and production capability flags are unchanged.
- Qishui and QQ generate no permission, request, or network call.
- Generated extension contains no remote executable code or credentials.

### Each enabled remote provider

- exact configured origin and least permission;
- official provider contract cited and pinned;
- per-user session isolation, CSRF, CORS, redaction, no-store, timeout, rate
  limit, restore, expiry, and logout tested;
- capabilities false until production and packaged-extension verification;
- independent provider failure leaves Local and other providers working.

### Product regression

- complete automated suite passes except documented opt-in/environment skips;
- real local audio imports and plays in Chromium;
- all nine original presets are switched through during playback;
- customization and User FX save/load/reload work;
- English -> Simplified Chinese -> English switching during playback preserves
  position, queue, lyrics/captions, visual, and customization;
- deletion tombstones and explicit re-import work after reload;
- build validation confirms 9 presets, 33 controls, locales, caption assets,
  strict CSP, exact permissions, no Node built-ins, and no secrets.

## External actions that cannot be automated

- Approve this architecture before provider runtime changes.
- For Spotify: create/select the official developer application, register the
  exact production Chromium redirect URL, configure the approved read-only
  scopes, accept provider terms, and complete a real account OAuth consent flow.
- For QQ or Qishui: supply evidence of an official approved consumer API/SDK and
  complete any provider-side application review before network integration is
  designed.
- For any provider capability: perform account-holder confirmation when the
  provider requires QR scan, consent, Premium/VIP entitlement, or application
  review.

## Specification self-review

The completed specification was checked against the audit and current 1.5.2
source before implementation planning.

- The original proposal to implement QQ and Qishui network integrations before
  Spotify conflicted with the donor audit. The rollout now keeps those providers
  separate but finishes truthful zero-network checkpoints before using
  Spotify's official API.
- A direct Spotify playback proposal conflicted with both the product's
  audio-reactive visuals and Spotify's current visual synchronization policy.
  The design now limits Spotify to metadata/library work and leaves playback
  `NOT_SUPPORTED` pending a separate review.
- A single multi-provider gateway conflicted with the protected NetEase
  checkpoint and session isolation priority. The design now uses separate
  provider services behind one extension contract.
- A browser-direct OAuth/token design would expose durable provider tokens to
  the extension. The PKCE verifier, access token, and refresh token now remain
  in the Spotify service; only the one-time Chrome callback reaches the worker.
- The compatibility risk from replacing the single active provider was resolved
  by retaining old registry methods while making Local the permanent default
  library and initializing remotes independently.
- Playback metadata and playback authorization are explicitly separate. No
  provider becomes playable because it returns a track or artwork record.
- Remote libraries, provider lyrics, artwork, media, sessions, and account data
  are explicitly excluded from Local playlist persistence and Google Sync.
- QQ and Qishui have no configured origin, permission, login action, or network
  fallback. All audited cookie/private/signing/decryption paths remain excluded.
- NetEase production behavior is migrated only through compatibility tests; its
  current authentication-only capabilities remain authoritative.
- Static/dynamic UI uses the central bilingual runtime while provider/user
  content remains untranslated.
- Strict CSP, local packaged scripts, least optional origins, fixed worker
  operations, redaction, and per-provider session destruction are specified.
- Every feature stage has an automated gate, and the final gate includes real
  local audio plus all nine original presets, customization, User FX, language
  switching, captions/lyrics, tombstones, import selection, and restart state.
- No unresolved implementation placeholder remains. The deliberate blockers are
  named provider/account/policy gates and do not imply working capabilities.

## Primary references

- Chrome Identity API:
  <https://developer.chrome.com/docs/extensions/reference/api/identity>
- Chrome permission model:
  <https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions>
- Manifest V3 CSP:
  <https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy>
- Spotify Authorization Code with PKCE:
  <https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow>
- Spotify scopes:
  <https://developer.spotify.com/documentation/web-api/concepts/scopes>
- Spotify February 2026 migration guide:
  <https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide>
- Spotify Web Playback SDK:
  <https://developer.spotify.com/documentation/web-playback-sdk>
- Spotify Developer Policy:
  <https://developer.spotify.com/policy>
