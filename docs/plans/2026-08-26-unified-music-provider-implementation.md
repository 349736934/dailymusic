# Daily Music federated provider implementation plan

> **Execution gate:** Do not edit provider runtime code until the user approves
> `docs/plans/2026-08-26-unified-music-provider-design.md`.

Date: 2026-08-26  
Baseline branch: `feature/automatic-captions`  
Baseline release: Daily Music 1.5.2  
Design: `docs/plans/2026-08-26-unified-music-provider-design.md`  
Audit: `docs/mineradio-provider-audit.md`

## Execution rules

1. Work in the current Daily Music worktree. Keep the separate Mineradio `main`
   checkout read-only at its audited revision.
2. At each task: write/modify the specified tests, run them and confirm the
   intended failure, implement the smallest valid change, rerun focused tests,
   run the listed regression set, update `PROGRESS.md` and the migration map,
   then commit.
3. Do not manually patch `chrome-extension/`; always regenerate it.
4. Do not turn a capability on until the packaged extension, real account flow,
   and production service have proved it.
5. Do not import donor network/auth/decryption code marked blocked or excluded.
6. Stop only for the approved design gate, an unavoidable provider account
   action, or a new material product/legal choice.
7. If an official provider contract is unavailable, finish that provider's
   truthful disabled/no-network checkpoint and continue to the next safe task.

## Task 0 — Protect baselines and start the migration map

**Create**

- `docs/mineradio-migration-map.md`

**Modify**

- `PROGRESS.md`

**Tests first**

- Extend `tests/chrome-1.4-docs.test.js` or create
  `tests/chrome-provider-migration-docs.test.js` to require the audit, design,
  plan, and migration map.
- Require migration-map columns: Daily Music destination, Mineradio source,
  original function/class, changes, reason, dependencies, attribution, tests,
  and status.
- Add the initial rows for provider-neutral ideas only. Do not claim source was
  adapted before code is changed.

**Red command**

```bash
node --test tests/chrome-provider-migration-docs.test.js
```

Expected red state: missing migration map.

**Implementation**

- Record immutable target/donor commits.
- Add rows for source-qualified identity, concurrent-search failure isolation,
  lazy playlist paging, explicit entitlement state, and account action
  capabilities with status `PLANNED`.
- Record excluded QQ, Qishui, Spotify Electron, and donor NetEase transports.
- Hash/status-check the donor checkout before and after the task.

**Verify**

```bash
node --test tests/chrome-provider-migration-docs.test.js
git -C <project> status --short
git -C <project> rev-parse HEAD
git diff --check
```

**Checkpoint**

```text
docs(chrome): start Mineradio provider migration map
```

## Task 1 — Extend normalized provider models without breaking 1.5.2

**Modify**

- `chrome-extension-src/providers/models.js`
- `tests/chrome-provider-models.test.js`
- `tests/chrome-provider-i18n.test.js`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Create**

- `tests/chrome-provider-contract.test.js`

**Tests first**

- Old capability keys remain present and exact booleans.
- New capability aliases are derived deterministically.
- Normalize artist, album, lyrics, search page, provider error, entitlement,
  and typed playback source records.
- Missing fields remain unknown/empty; no timestamps, playability, entitlement,
  or provider content are invented.
- Stable IDs distinguish providers even when raw IDs match.
- `sourceMetadata` is immutable and cannot contain credential-shaped fields.
- Playback modes accept only `local-object-url`, `authorized-url`,
  `provider-sdk`, `remote-control`, or `unavailable`.
- Provider errors redact upstream bodies/tokens and keep a safe code,
  `providerId`, operation, and retryability.
- User content in every record survives English and Chinese runtime switching
  byte-for-byte.

**Red command**

```bash
node --test tests/chrome-provider-models.test.js tests/chrome-provider-contract.test.js tests/chrome-provider-i18n.test.js
```

Expected red state: new normalizers/capabilities/playback source are absent.

**Implementation**

- Add normalized constructors beside the existing track/playlist/account
  functions.
- Retain `name`, `artist`, `album`, `duration`, `cover`, and current capability
  fields for source/runtime compatibility.
- Add canonical fields (`title`, `artists`, `durationMs`, availability) without
  forcing providers to populate them.
- Centralize capability aliasing and error creation in this file.

**Verify**

```bash
node --test tests/chrome-provider-models.test.js tests/chrome-provider-contract.test.js tests/chrome-provider-i18n.test.js tests/chrome-netease-provider.test.js tests/chrome-qishui-provider.test.js tests/chrome-music-provider.test.js
git diff --check
```

**Checkpoint**

```text
refactor(chrome): extend normalized provider contracts
```

## Task 2 — Make the registry concurrent while Local remains default

**Modify**

- `chrome-extension-src/providers/music-provider.js`
- `chrome-extension-src/providers/local-music-provider.js`
- `tests/chrome-music-provider.test.js`
- `tests/chrome-local-provider-state.test.js`
- `tests/chrome-provider-queue.test.js`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Create**

- `tests/chrome-provider-lifecycle.test.js`

**Tests first**

- Local initializes first and is always `defaultLibraryProviderId`.
- Multiple providers initialize with independent results.
- A throwing/timeout remote provider records an error without rejecting registry
  readiness or removing Local.
- Selecting a remote provider view does not change the active local library,
  queue, current track, or playback state.
- Provider state subscriptions unsubscribe cleanly.
- Logout/provider removal cannot clear another provider's state.
- Existing `activate`, `getActive`, `ready`, and old provider objects remain
  compatible during migration.

**Red command**

```bash
node --test tests/chrome-provider-lifecycle.test.js tests/chrome-music-provider.test.js tests/chrome-local-provider-state.test.js tests/chrome-provider-queue.test.js
```

Expected red state: registry represents exactly one active provider.

**Implementation**

- Add independent `initializeAll`, descriptor/state lookup, availability, and
  selected-view state.
- Keep the compatibility active provider set to Local in the Chrome edition.
- Supply capability-error fallbacks for every optional contract method.
- Never serialize provider instances or session material.

**Verify**

```bash
node --test tests/chrome-provider-lifecycle.test.js tests/chrome-music-provider.test.js tests/chrome-local-provider-state.test.js tests/chrome-provider-queue.test.js tests/chrome-local-persistence.test.js
npm run build:chrome
git diff --check
```

**Checkpoint**

```text
refactor(chrome): keep providers concurrent and Local default
```

## Task 3 — Generalize build configuration and worker transport

**Modify**

- `scripts/build-chrome-extension.js`
- `chrome-extension-src/background.js`
- `chrome-extension-src/providers/gateway-client.js`
- `tests/chrome-gateway-background.test.js`
- `tests/chrome-gateway-permissions.test.js`
- `tests/chrome-1.4-build.test.js`
- `tests/chrome-1.5-build.test.js`
- `tests/chrome-1.5-security.test.js`
- `tests/chrome-release-package.test.js`
- `chrome-extension-src/SECURITY.md`
- `chrome-extension-src/PRIVACY.md`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Create**

- `chrome-extension-src/providers/background-provider-routes.js`
- `tests/chrome-provider-config.test.js`
- `tests/chrome-provider-transport.test.js`

**Tests first**

- Unconfigured builds declare no provider optional host permissions.
- One or more configured providers produce only their exact HTTPS origin
  patterns, sorted and deduplicated.
- Loopback is development-only; URLs with paths, credentials, query, fragment,
  wildcard host, or unsafe scheme fail the build.
- Credential-shaped provider environment variables fail if they would enter the
  extension build.
- `provider:request` accepts only registered providers, fixed operations, and
  operation-specific validated parameters.
- Caller-supplied URL, method, headers, cookies, redirect, or transform is
  ignored/rejected before permission/fetch.
- Permission is requested only for the selected provider and denial makes no
  request.
- CSRF tokens are isolated per provider in the worker.
- Cross-extension senders, foreign OAuth callbacks, invalid authorization URLs,
  timeouts, non-JSON responses, and oversized responses fail closed.
- Existing `netease:request` remains a temporary compatibility alias and maps to
  byte-equivalent NetEase descriptors.
- Qishui and QQ have no origin and cannot call fetch.
- Strict CSP and no remote scripts remain.

**Red command**

```bash
node --test tests/chrome-provider-config.test.js tests/chrome-provider-transport.test.js tests/chrome-gateway-background.test.js tests/chrome-gateway-permissions.test.js tests/chrome-1.5-security.test.js
```

Expected red state: config/client/worker are hard-coded to NetEase.

**Implementation**

- Generate `providers` config while retaining the current public `netease`
  shape for one release.
- Move fixed NetEase operation descriptors to
  `background-provider-routes.js`; do not change route paths or envelopes.
- Add a generic provider-scoped dispatcher and exact permission resolver.
- Keep fetch in the service worker. Provider page code remains network-free.
- Import the route module before background initialization in the generated
  worker.
- Add build validators for provider IDs, origins, descriptor presence, and
  credential absence.

**Verify**

```bash
node --test tests/chrome-provider-config.test.js tests/chrome-provider-transport.test.js tests/chrome-gateway-background.test.js tests/chrome-gateway-permissions.test.js tests/chrome-netease-live-contract.test.js tests/chrome-netease-provider.test.js tests/chrome-1.4-build.test.js tests/chrome-1.5-build.test.js tests/chrome-1.5-security.test.js
npm run build:chrome
node --test tests/chrome-release-package.test.js
git diff --check
```

**Checkpoint**

```text
refactor(chrome): federate provider gateway transport
```

## Task 4 — Migrate NetEase to the generic seam with zero behavior change

**Modify**

- `chrome-extension-src/providers/netease-music-provider.js`
- `chrome-extension-src/providers/gateway-client.js`
- `tests/chrome-netease-provider.test.js`
- `tests/chrome-netease-live-contract.test.js`
- `tests/chrome-gateway-background.test.js`
- `docs/NETEASE_GATEWAY_DEPLOYMENT.md`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first**

- Run old and new clients against the same fake gateway envelope and assert
  equivalent capability, session, QR, scanned, authenticated, expired, failed,
  logout, permission, error, and CSRF behavior.
- Assert production capabilities remain authentication-only.
- Assert the one-time NetEase authorization URL remains hidden from the page and
  no tab is opened.
- Assert session restore does not autoplay or reset UI/player state.

**Red command**

```bash
node --test tests/chrome-netease-provider.test.js tests/chrome-netease-live-contract.test.js tests/chrome-gateway-background.test.js
```

Expected red state: provider still calls the NetEase-only client method.

**Implementation**

- Call `gateway.request('netease', operation, params)` and the scoped permission
  method.
- Preserve all state strings and QR polling behavior unless a failing regression
  proves a bug.
- Do not edit gateway production operations or enable content capabilities.

**Verify**

```bash
node --test tests/chrome-netease-provider.test.js tests/chrome-netease-live-contract.test.js tests/chrome-gateway-background.test.js tests/chrome-gateway-permissions.test.js
npm --prefix netease-gateway test
npm exec --prefix=netease-gateway -- vercel build --prod
npm run build:chrome
git diff --check
```

Production smoke checks after deployment only if the code changed the deployed
gateway; otherwise verify the existing health/capabilities/session/CORS/spoof
endpoints and do not redeploy needlessly.

**Checkpoint**

```text
refactor(chrome): preserve NetEase behind provider transport
```

## Task 5 — Add provider-aware search and library controllers

**Create**

- `chrome-extension-src/providers/provider-search.js`
- `chrome-extension-src/providers/provider-library.js`
- `tests/chrome-provider-search.test.js`
- `tests/chrome-provider-library.test.js`

**Modify**

- `chrome-extension-src/provider-integration.js`
- `scripts/build-chrome-extension.js`
- `tests/chrome-provider-queue.test.js`
- `tests/chrome-provider-playback.test.js`
- `tests/chrome-lyrics-runtime.test.js`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first**

- `All` uses independent promises and returns Local results when a remote
  provider rejects, times out, is signed out, or is unavailable.
- Coming Soon/non-search providers are never called.
- Provider IDs are stable; same title/artist across providers is not collapsed.
- Paging/cursor/errors remain scoped to each provider section.
- User content is not translated or HTML-injected.
- Remote playlists/liked songs never enter Local IndexedDB playlist records.
- Logout clears only provider view cache.
- Queue add/play uses typed playback source; metadata-only items are unplayable.
- A failed remote resolution leaves current track, position, queue, selected
  visual, lyrics/captions, and customization unchanged.
- Provider lyrics enter the existing resolver below embedded/sidecar/user timed
  sources and stay excluded from Google Sync.

**Red command**

```bash
node --test tests/chrome-provider-search.test.js tests/chrome-provider-library.test.js tests/chrome-provider-queue.test.js tests/chrome-provider-playback.test.js tests/chrome-lyrics-runtime.test.js
```

Expected red state: provider search/library controllers and typed playback
handling do not exist.

**Implementation**

- Implement pure controllers first, with dependency-injected registry/timeout.
- Add `PlaybackSource` handling to the existing integration without changing the
  player or visual engine.
- Keep current provider UI functional until Task 6 consumes the controllers.

**Verify**

```bash
node --test tests/chrome-provider-search.test.js tests/chrome-provider-library.test.js tests/chrome-provider-queue.test.js tests/chrome-provider-playback.test.js tests/chrome-lyrics-resolver.test.js tests/chrome-lyrics-runtime.test.js tests/chrome-google-sync-schema.test.js
npm run build:chrome
git diff --check
```

**Checkpoint**

```text
feat(chrome): isolate provider search and libraries
```

## Task 6 — Convert account/search UI to provider descriptors

**Modify**

- `chrome-extension-src/provider-ui.js`
- `chrome-extension-src/extension-local.css`
- `chrome-extension-src/i18n/en-US.js`
- `chrome-extension-src/i18n/zh-CN.js`
- `tests/chrome-provider-ui.test.js`
- `tests/chrome-provider-language-runtime.test.js`
- `tests/chrome-provider-i18n.test.js`
- `tests/chrome-i18n-complete.test.js`
- `tests/chrome-account-center-1.5.1.test.js`
- `scripts/build-chrome-extension.js`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Create**

- `tests/chrome-provider-ui-isolation.test.js`

**Tests first**

- Cards and actions derive from descriptors/capabilities, not provider-specific
  login assumptions.
- Local and Google remain functional and visually unchanged.
- NetEase QR/status/profile/logout output remains equivalent.
- QQ and Qishui show bilingual Coming Soon/unavailable reasons, no enabled login
  action, and no network action.
- Spotify remains disabled until its configured provider is present.
- Search tabs show only Local and configured/search-capable providers; `All`
  displays partial failures without hiding successes.
- English -> Chinese -> English rerenders provider chrome without replacing
  provider instances or changing playback, queue, lyrics/captions, visual, or
  customization state.
- Song/artist/album/playlist names and provider account display names remain
  byte-identical and are rendered with `textContent`.
- Missing translation keys fail the test.

**Red command**

```bash
node --test tests/chrome-provider-ui-isolation.test.js tests/chrome-provider-ui.test.js tests/chrome-provider-language-runtime.test.js tests/chrome-provider-i18n.test.js tests/chrome-i18n-complete.test.js tests/chrome-account-center-1.5.1.test.js
```

Expected red state: account UI uses hard-coded provider lists/actions.

**Implementation**

- Replace hard-coded network-provider rendering/actions with descriptor-driven
  renderers and action dispatch.
- Retain Google as its existing non-music sync account adapter.
- Use the new search/library controllers without duplicating pages.
- Localize only UI chrome and safe error/status keys.

**Verify**

```bash
node --test tests/chrome-provider-ui-isolation.test.js tests/chrome-provider-ui.test.js tests/chrome-provider-language-runtime.test.js tests/chrome-provider-i18n.test.js tests/chrome-i18n-complete.test.js tests/chrome-i18n-dynamic.test.js tests/chrome-account-center-1.5.1.test.js tests/chrome-google-sync-ui-render.test.js
npm run build:chrome
git diff --check
```

**Checkpoint**

```text
feat(chrome): render provider accounts from capabilities
```

## Task 7 — Complete the QQ Music readiness checkpoint

The donor audit found no approved transport. This task deliberately produces a
tested disabled provider, not a fake QQ integration.

**Create**

- `chrome-extension-src/providers/qq-music-provider.js`
- `tests/chrome-qq-provider.test.js`

**Modify**

- `scripts/build-chrome-extension.js`
- `chrome-extension-src/provider-ui.js`
- both i18n dictionaries
- `chrome-extension-src/SECURITY.md`
- `chrome-extension-src/PRIVACY.md`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first**

- Descriptor is registered with all remote capabilities false, status
  `blocked_by_provider`, and `networkEnabled: false`.
- Initialization/search/library/profile/login/logout/playback cause zero fetch,
  zero permission request, zero tab/window, and no cookie access.
- No QQ domain, private route, signing salt, cookie field, vkey, VIP probe, HTTP
  URL, or donor network dependency appears in source or generated output.
- UI is bilingual and does not offer login.

**Red command**

```bash
node --test tests/chrome-qq-provider.test.js tests/chrome-1.5-security.test.js tests/chrome-provider-ui-isolation.test.js
```

Expected red state: a provider object is not yet registered.

**Implementation**

- Add only a capability-false provider object following the Qishui pattern.
- Record each rejected donor QQ function in the migration map as
  `SECURITY_EXCLUDED` or `BLOCKED_BY_PROVIDER`.

**Verify**

```bash
node --test tests/chrome-qq-provider.test.js tests/chrome-provider-ui-isolation.test.js tests/chrome-provider-config.test.js tests/chrome-1.5-security.test.js tests/chrome-1.5-build.test.js
npm run build:chrome
git diff --check
```

**Checkpoint**

```text
feat(chrome): add network-free QQ provider boundary
```

## Task 8 — Harden the Qishui zero-network readiness checkpoint

**Modify**

- `chrome-extension-src/providers/qishui-music-provider.js`
- `tests/chrome-qishui-provider.test.js`
- `tests/chrome-1.5-security.test.js`
- `scripts/build-chrome-extension.js`
- both i18n dictionaries as needed
- `chrome-extension-src/SECURITY.md`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first**

- Every method returns normalized empty/unavailable behavior without fetch,
  permission, tab/window, storage token, or timer-based polling.
- Status is `blocked_by_provider`/Coming Soon and `networkEnabled: false`.
- Generated output contains no Qishui/Douyin/Passport endpoint, opaque signing
  runtime, `spade_a`, AES-CTR decryptor, entitlement bypass, cookie, or secret.
- Local and NetEase initialize normally when Qishui is present.

**Red command**

```bash
node --test tests/chrome-qishui-provider.test.js tests/chrome-1.5-security.test.js tests/chrome-provider-lifecycle.test.js
```

Expected red state: current provider lacks the full normalized contract/status
assertions.

**Implementation**

- Expand only the normalized disabled contract and stable failure responses.
- Do not add gateway configuration or a host permission.

**Verify**

```bash
node --test tests/chrome-qishui-provider.test.js tests/chrome-qq-provider.test.js tests/chrome-provider-lifecycle.test.js tests/chrome-provider-config.test.js tests/chrome-1.5-security.test.js
npm run build:chrome
git diff --check
```

**Checkpoint**

```text
test(chrome): enforce Qishui zero-network boundary
```

## Task 9 — Build the isolated Spotify metadata/library gateway

**Account gate before production configuration:** the user must approve the
design, create/select the Spotify developer application, register the exact
production redirect URI, and authorize the documented read-only scopes. Source
and credential-free tests can be completed before this account action. No
Spotify capability is marked working before the real flow passes.

**Create**

- `spotify-gateway/package.json`
- `spotify-gateway/package-lock.json`
- `spotify-gateway/vercel.json`
- `spotify-gateway/.env.example`
- `spotify-gateway/.gitignore`
- `spotify-gateway/README.md`
- `spotify-gateway/api/gateway.js`
- `spotify-gateway/src/app.js`
- `spotify-gateway/src/config.js`
- `spotify-gateway/src/cors.js`
- `spotify-gateway/src/csrf.js`
- `spotify-gateway/src/errors.js`
- `spotify-gateway/src/oauth.js`
- `spotify-gateway/src/spotify-client.js`
- `spotify-gateway/src/sessions.js`
- `spotify-gateway/src/redaction.js`
- `spotify-gateway/src/rate-limit.js`
- `spotify-gateway/src/validation.js`
- `spotify-gateway/src/response.js`
- `spotify-gateway/tests/config.test.js`
- `spotify-gateway/tests/cors.test.js`
- `spotify-gateway/tests/oauth.test.js`
- `spotify-gateway/tests/routes.test.js`
- `spotify-gateway/tests/sessions.test.js`
- `spotify-gateway/tests/redaction.test.js`
- `spotify-gateway/tests/security.test.js`
- `spotify-gateway/tests/vercel-config.test.js`
- `docs/SPOTIFY_GATEWAY_DEPLOYMENT.md`

**Modify**

- root `.gitignore` if required
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first**

- Configuration accepts an HTTPS production origin, exact extension origin,
  public client ID, encryption/session keys, and approved redirect URI; missing
  or unsafe production values fail closed.
- `.env.example` contains names/placeholders only; no credential value.
- OAuth start creates random one-time state plus PKCE verifier/challenge and
  stores the verifier server-side with expiry.
- OAuth callback rejects wrong state, wrong session, replay, expiry, wrong
  redirect, unexpected code fields, and provider errors.
- Token exchange/refresh uses official Spotify Accounts endpoints and never
  returns access/refresh tokens to the extension.
- Only the required subset of `user-read-private`, `user-library-read`,
  `playlist-read-private`, and `playlist-read-collaborative` is requested;
  email, playback, streaming, follow, and write scopes fail the configuration
  test.
- Sessions are per-user, encrypted at rest, no-store, and deleted on logout.
- CORS/spoof/CSRF/rate limits/timeouts/input sizes/redaction match the design.
- Routes expose capabilities, session, auth start/complete, profile, search,
  playlists, playlist details, and saved tracks using official current API
  shapes.
- February 2026 endpoint changes are represented in fixtures/contracts; donor
  deprecated playlist/library calls are not copied.
- Playback and lyrics routes do not exist; their capabilities are false.
- Vercel output contains the complete production dependency closure in an
  isolated temporary root.

**Red command**

```bash
npm --prefix spotify-gateway test
```

Expected red state: gateway does not exist.

**Implementation**

- Adapt only provider-neutral PKCE/state and normalization concepts identified
  in the donor audit. Rewrite Electron callback/disk token storage for the
  encrypted server session.
- Use an injected fake Spotify client in unit tests; never use a developer token
  in fixtures.
- Pin dependencies and official endpoint contract; set all capabilities false
  by default until deployment/account QA.

**Verify before deployment**

```bash
npm --prefix spotify-gateway ci
npm --prefix spotify-gateway test
npm --prefix spotify-gateway audit --omit=dev
npm exec --prefix=spotify-gateway -- vercel build --prod
git diff --check
```

Do not print secret values while configuring Vercel. Use server-only environment
variables and verify names/presence separately from values.

**Checkpoint**

```text
feat(spotify): add isolated read-only OAuth gateway
```

## Task 10 — Add the Spotify Chrome provider and OAuth handoff

**Create**

- `chrome-extension-src/providers/spotify-music-provider.js`
- `tests/chrome-spotify-provider.test.js`
- `tests/chrome-spotify-oauth.test.js`
- `tests/chrome-spotify-policy.test.js`

**Modify**

- `chrome-extension-src/providers/background-provider-routes.js`
- `chrome-extension-src/providers/gateway-client.js`
- `chrome-extension-src/background.js`
- `chrome-extension-src/provider-ui.js`
- `scripts/build-chrome-extension.js`
- `chrome-extension-src/manifest.json` only if the build cannot safely add the
  already-used `identity` permission conditionally
- both i18n dictionaries
- `chrome-extension-src/PRIVACY.md`
- `chrome-extension-src/SECURITY.md`
- `chrome-extension-src/STORE_LISTING.md`
- `docs/SPOTIFY_GATEWAY_DEPLOYMENT.md`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first**

- Unconfigured Spotify has no origin, no permission, no OAuth call, and polished
  bilingual not-configured state.
- Configured Spotify adds exactly its HTTPS gateway optional origin and
  `identity` without `identity.email` unless Google Sync separately needs it.
- `getRedirectURL('spotify')` result must match the configured production
  extension ID/allowed callback.
- OAuth begins only from a user action after permission grant.
- `launchWebAuthFlow` gets only a validated official Spotify authorization URL.
- Callback is returned only to the worker; code/state/tokens never reach page UI
  or local/chrome storage.
- Cancel, wrong redirect, provider error, state replay, timeout, revoked session,
  and permission denial are normalized and isolated.
- Profile/search/playlists/saved tracks normalize content without translation.
- Logout clears only Spotify state/cache.
- `playback`, `lyrics`, and write capabilities are false; `resolvePlayback`
  returns unavailable and no SDK/remote script is loaded.

**Red command**

```bash
node --test tests/chrome-spotify-provider.test.js tests/chrome-spotify-oauth.test.js tests/chrome-spotify-policy.test.js tests/chrome-provider-config.test.js tests/chrome-provider-transport.test.js
```

Expected red state: Spotify provider and OAuth worker operation are absent.

**Implementation**

- Add `beginOAuth` as a distinct fixed worker operation; do not make the page a
  generic identity caller.
- Register Spotify only as read-only profile/search/library metadata.
- Use the shared search/library controllers and descriptor UI.
- Keep playback unavailable regardless of an account's Premium state.

**Verify before production status changes**

```bash
node --test tests/chrome-spotify-provider.test.js tests/chrome-spotify-oauth.test.js tests/chrome-spotify-policy.test.js tests/chrome-provider-config.test.js tests/chrome-provider-transport.test.js tests/chrome-provider-ui-isolation.test.js tests/chrome-i18n-complete.test.js tests/chrome-1.5-security.test.js
npm run build:chrome
git diff --check
```

**Production/account QA**

1. Deploy the separate Spotify gateway.
2. Verify health, exact extension CORS, spoof rejection, no-store, capability
   response, and unconfigured/unauthenticated session.
3. Build the packaged extension with exact gateway origin.
4. User performs real Spotify OAuth consent.
5. Verify profile, search, playlist paging, saved tracks, reload restore, token
   refresh when practical, logout, and reload signed out.
6. Verify no Spotify token/code/state in extension storage, logs, generated
   bundle, screenshots, or release archive.
7. Keep any capability false if its individual QA fails.

**Checkpoint**

```text
feat(chrome): add official read-only Spotify provider
```

## Task 11 — Probe additional official NetEase capabilities one at a time

This task may conclude with no new capability. Donor private APIs are not a
fallback.

**Modify only when official support is proven**

- `netease-gateway/src/capabilities.js`
- `netease-gateway/src/ncm-cli-transport.js`
- `netease-gateway/src/app.js`
- matching gateway tests
- `chrome-extension-src/providers/netease-music-provider.js`
- matching Chrome tests/UI/i18n/docs
- `docs/NETEASE_OFFICIAL_CAPABILITIES.md`
- `docs/mineradio-migration-map.md`
- `PROGRESS.md`

**Tests first per capability**

- Add one failing official CLI contract test for exactly one of profile, search,
  playlists, playlist details, liked songs, lyrics, or legitimate playback.
- Require normalized result, user/session isolation, error redaction, timeout,
  logout behavior, packaged Vercel dependency closure, and false-by-default
  production flag.
- For playback, require documented authorization, entitlement, territory,
  expiry, content-type, and existing-player compatibility. Never port private
  URL resolution.

**Probe commands**

```bash
npm --prefix netease-gateway test
npm exec --prefix=netease-gateway -- vercel build --prod
```

If the pinned official interface cannot prove the operation, document
`BLOCKED_BY_PROVIDER`, leave code/capability false, and do not create a route.

**Verify each successful capability**

- gateway unit/contract/isolated bundle suite;
- production deployment/CORS/spoof/session checks;
- real packaged-extension account action;
- restore/logout/failure isolation;
- full Local/visual regression.

**Checkpoint per capability**

```text
feat(netease): add verified official <capability>
```

If none are supported:

```text
docs(netease): record official capability limits
```

## Task 12 — Full automated, security, licensing, and archive verification

**Modify**

- `docs/mineradio-migration-map.md`
- `chrome-extension-src/NOTICE.md`
- root `NOTICE` and/or `docs/THIRD_PARTY_PORTS.md` only where actual adaptation
  requires attribution
- `chrome-extension-src/PRIVACY.md`
- `chrome-extension-src/SECURITY.md`
- `chrome-extension-src/STORE_LISTING.md`
- `chrome-extension-src/CHANGELOG.md`
- `chrome-extension-src/RELEASE.md`
- `PROGRESS.md`
- release/package tests as required

**Create/modify tests first**

- provider matrix documentation matches generated capability configuration;
- migration-map adapted rows point to real target tests;
- CSP/local scripts/no Node built-ins/permissions/hosts/secrets checks;
- exact provider source list and script order;
- 9 presets, required assets, 33 controls, both locales, missing keys, User FX,
  captions, Google exclusions, tombstones, import playback, and provider
  failure isolation;
- release archive contains no `.env`, Vercel link state, cookie/token/session
  file, key, secret, donor private endpoint, remote executable code, or
  `node_modules`.

**Automated verification**

```bash
npm ci
npm test
npm run test:chrome
npm run build:chrome
npm run package:chrome
npm --prefix netease-gateway ci
npm --prefix netease-gateway test
npm exec --prefix=netease-gateway -- vercel build --prod
```

If Spotify was implemented:

```bash
npm --prefix spotify-gateway ci
npm --prefix spotify-gateway test
npm exec --prefix=spotify-gateway -- vercel build --prod
```

Run audits and document upstream findings rather than hiding them:

```bash
npm audit
npm --prefix netease-gateway audit --omit=dev
npm --prefix spotify-gateway audit --omit=dev
```

Search tracked source and final archives for credential types without printing
matched secret values. Verify the donor checkout is still clean and unchanged.

**Checkpoint**

```text
test(chrome): verify federated provider security and packaging
```

## Task 13 — Real-audio Chromium and provider QA

Use the generated unpacked extension in Chromium with a real local audio file.
Do not substitute source inspection for runtime verification.

**Local regression checklist**

1. Start with every remote provider offline/denied and import real audio.
2. Confirm the newly imported track is selected by stable imported ID and plays.
3. Pause/resume, seek, change volume, previous/next, edit queue, and verify local
   playlists, artwork, embedded/sidecar lyrics, captions, and no startup
   autoplay.
4. While the song is playing, switch through all nine original visual presets
   forward and backward.
5. Change browser-compatible visual controls; save/load/export/import a User FX
   preset; reload and confirm persistence.
6. Switch English -> Simplified Chinese -> English during playback. Confirm
   unchanged playback position, queue, lyrics/captions, selected preset,
   customization, and provider content.
7. Delete a local track, reload/reconnect folder, and confirm the tombstone
   prevents resurrection. Explicitly re-import and confirm restoration.
8. Restart the extension and verify language, visuals, customization, Local
   library/playlists, User FX, and provider account isolation.

**Provider isolation checklist**

- Deny/revoke each optional origin and confirm only that provider fails.
- Force a provider timeout/error during Local playback; audio and visuals must
  continue.
- Confirm QQ and Qishui make zero network requests.
- Recheck NetEase QR/session/logout against the current production gateway.
- If Spotify is configured, complete real OAuth/profile/search/library/reload/
  logout. Confirm play stays unavailable and no remote SDK/script loads.

Record exact Chromium version, extension ID, build commit, fixture identity,
network/console observations, capability matrix, and pass/fail evidence in a new
versioned document under `docs/qa/`.

**Runtime commands**

```bash
MINERADIO_RUN_CAPTION_QA=1 node --test tests/chrome-caption-runtime.test.js
MINERADIO_RUN_15_QA=1 node --test tests/chrome-1.5-runtime.test.js
```

Extend the versioned runtime harness rather than replacing the manual checklist.

**Checkpoint**

```text
test(chrome): verify providers with real audio in Chromium
```

## Task 14 — Package and final handoff

Do not pick or publish a new version number without an explicit release decision.
When authorized, update all version-bearing source/docs/tests through the build
pipeline and generate extension plus source archives using the established
Daily Music naming convention.

**Verify**

```bash
npm test
npm run test:chrome
npm run package:chrome
shasum -a 256 release/*.zip
git status --short
git diff --check
```

The final report must include:

- final version, commit, archive paths, and SHA-256 hashes;
- exact automated counts and intentional skips;
- real-audio Chromium results including all nine visuals;
- live provider/account checks actually performed;
- truthful Local/NetEase/QQ/Qishui/Spotify matrix;
- NetEase work preserved and any official additions;
- every Mineradio donor function adapted and every material piece rejected;
- external account/provider actions remaining;
- exact extension permissions and gateway origins;
- session isolation, OAuth redirect, CORS, CSRF, CSP, logging, and logout review;
- dependency audit limitations;
- license/NOTICE/migration-map status;
- confirmation that release archives contain no provider secret, cookie, token,
  OAuth code/verifier, AppSecret, private key, session file, or remote executable
  code.

**Final checkpoint**

```text
release(chrome): package verified federated provider build
```

## Stop conditions during execution

Pause and request the user's action only when one of these is reached:

- architecture approval before Task 0 runtime execution;
- Spotify developer application/redirect/scopes/consent;
- NetEase or another approved provider requires the account holder to scan or
  confirm a real authorization;
- an official QQ/Qishui contract requires provider-side application approval;
- a provider policy/legal choice materially changes whether Daily Music may
  offer the requested feature.

Test failures, deployment faults, missing code, or ordinary implementation
choices are not approval stops; investigate and correct them within scope.

## Plan self-review

- Every runtime task starts with a focused failing test and an expected red
  reason, followed by implementation, focused verification, regression, docs,
  and a commit checkpoint.
- Exact current files are named; explicitly new files are marked `Create`.
- Generated `chrome-extension/` is never an edit target.
- NetEase, QQ, Qishui, and Spotify are separate checkpoints rather than one
  multi-provider patch.
- QQ and Qishui tasks cannot accidentally claim network capability; their tests
  require no origin, permission, request, cookie, signing, or playback path.
- Spotify code can be unit-tested before an account action, but no production
  capability changes until the packaged real-account flow passes.
- Spotify playback, remote SDK loading, and playback scopes are excluded.
- Additional NetEase capability work can truthfully end with documentation and
  false flags when the official interface does not support it.
- Local/offline, all visuals, customization, User FX, live i18n, Google Sync,
  lyrics/captions, tombstones, import selection, CSP, security, licensing, and
  archive checks all have explicit regression gates.
- The final version number is intentionally not guessed; version mutation and
  store submission require the user's release decision after verified scope is
  known.
