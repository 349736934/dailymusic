# Daily Music NetEase Gateway Deployment

This guide prepares the optional official NetEase login integration in Daily
Music / MineRadio Local 1.5.2. Local Music remains local, offline-capable, and
independent of this gateway. Read `NETEASE_NCM_CLI_CONTRACT.md` and
`NETEASE_OFFICIAL_CAPABILITIES.md` before deployment.

The verified official package is `@music163/ncm-cli` version `0.1.7`. The
gateway requires Node.js 20 or newer because its private Blob SDK does. The
official QR flow stores encrypted CLI config/device state in an isolated home.
On Vercel, Daily Music checkpoints a strict bounded allowlist of those files as
an AES-256-GCM encrypted private Blob and restores it before the next official
command. Correctness does not rely on a warm function or durable `/tmp`.

## 1. Register Daily Music with NetEase

Use the official NetEase Cloud Music developer enrollment portal, complete the
developer identity process, and create or retain the application approved for
Daily Music. Keep enrollment and approval records outside Git.

## 2. Obtain the official credentials

Use only the application `appId` and `privateKey` issued by the official portal.
Do not use cookies, scraped sessions, reverse-engineered `/weapi` or `/eapi`
routes, mobile-client impersonation, or `NeteaseCloudMusicApi`.

## 3. Confirm the approved scopes

The 1.5.2 production adapter enables authentication only. Profile, search,
playlists, liked songs, recommendations, lyrics, track metadata, artwork,
playback, and audio quality stay false until the exact official command/output
contract is observed and tested with the enrolled application. Full-track
playback is unavailable and disabled; a local CLI play command is not proof of
authorization to deliver browser audio.

Full-track playback remains unavailable and disabled in 1.5.2.

## 4. Configure the appId

Set `NETEASE_APP_ID` in the host's encrypted server-side secret store. Never
place it in the extension or commit a populated `.env` file.

## 5. Configure the privateKey

Set `NETEASE_PRIVATE_KEY` only in the server-side secret store. It must never
enter the extension, browser, logs, Git history, source archive, or Chrome ZIP.
Configure these variables in the canonical Vercel project's server-side
Production environment:

```text
NETEASE_APP_ID=<server-secret>
NETEASE_PRIVATE_KEY=<server-secret>
ALLOWED_EXTENSION_ORIGINS=chrome-extension://<published-extension-id>
SESSION_SECRET=<server-secret-at-least-32-random-characters>
NETEASE_CLI_RUNTIME=vercel-blob
BLOB_STORE_ID=<Vercel-managed private Blob store ID>
```

`ALLOWED_EXTENSION_ORIGINS` accepts exact extension origins only in production.
Vercel supplies the short-lived OIDC token through each Function invocation;
the current Blob SDK resolves that request-scoped token, so do not add or copy a
long-lived token into application configuration. Vercel manages the Blob store
identity; never copy it into the extension or repository. A non-Vercel
persistent host remains supported with `NETEASE_CLI_RUNTIME=persistent` and an
absolute non-root `NETEASE_CLI_STATE_DIR`. These values are placeholders, not
credentials.

## 6. Deploy the gateway

Deploy `netease-gateway/` to the existing canonical Vercel project. Install the
locked dependencies with `npm ci`; do not use a global or floating CLI. The
Vercel adapter bounds request bodies, preserves multiple `Set-Cookie` headers,
uses no arbitrary proxy target, and enables authentication only when the
official executable, complete server credentials, exact origin, and private
Blob connection are all available. Any missing prerequisite fails closed.

Preserve the original `Origin`, cookies, `Set-Cookie`, status, and CORS headers.
Manifest V3 service-worker requests may omit `Origin`, so also preserve
`X-MineRadio-Extension-Origin`. That attestation must exactly match
`ALLOWED_EXTENSION_ORIGINS` and is not authentication by itself. Keep sessions,
CSRF, validation, timeouts, request limits, and rate limits enabled.

## 7. Obtain the HTTPS URL

Use the dedicated canonical HTTPS origin
`https://mineradio-netease-gateway.vercel.app`.
Do not use a path, query, fragment, embedded credential, wildcard, redirecting
HTTP URL, or shared generic proxy. Confirm both health routes return only:

```text
GET /health
GET /api/health
```

```json
{"status":"ok"}
```

Then verify `GET /api/netease/capabilities` reports only authentication true.
No response may reveal an app ID, secret, state path,
authorization URL, cookie, device identifier, or internal CLI output.

## 8. Configure the URL in Daily Music

Build the Chrome package with the canonical origin only:

```bash
MINERADIO_NETEASE_GATEWAY_URL=https://mineradio-netease-gateway.vercel.app npm run build:chrome
```

The build adds exactly that origin as an optional host permission. Chrome does
not grant access until the user chooses Connect. HTTP loopback is development
only and must never be uploaded to the Chrome Web Store.

NetEase uses the provider-scoped page message
`provider:request` with `providerId: "netease"`. The service worker resolves
that message through fixed NetEase operation descriptors before checking the
exact optional permission or fetching. The temporary `netease:request` message
is a compatibility alias only; both forms resolve to the same method/path/body
contract, and page code cannot supply a URL, method, header, cookie, or CSRF
token.

## 9. Test official authentication

Install the configured unpacked build under the published extension ID. Start a
local song, open Account, choose NetEase, and select Connect. Verify the Chrome
permission prompt names only the canonical gateway. Scan the locally rendered
QR with the official NetEase Cloud Music app and confirm authorization.

Verify pending, scanned (when emitted), authorized, expired, failed, refresh,
session restoration, and logout states. Confirm playback time, local queue,
captions, lyrics, active visual, settings, Google Sync, and all nine visual
presets remain untouched. Stop the gateway and confirm Local Music still works.
Do not enable profile/discovery/playback based on mock data.

The browser receives only a signed, `Secure`, `HttpOnly`, `SameSite=None`
gateway session cookie and safe UI fields. Official CLI state remains in the
private per-session directory and is removed on logout or bounded expiry.

## 10. Rotate or revoke credentials

Revoke or rotate access through the official portal, replace
`NETEASE_PRIVATE_KEY` in the host's secret store, rotate `SESSION_SECRET` when
all browser sessions must be invalidated, redeploy, and remove obsolete allowed
origins. If compromise is suspected, disable authentication and revoke first;
inspect only redacted operational logs before issuing replacements.

## Data and retention boundary

```text
Local file -> Chrome extension -> local playback/visuals/captions/storage only
Explicit NetEase login -> Chrome service worker -> canonical HTTPS gateway
                       -> pinned official ncm-cli -> official authorization
```

Local audio, filenames, local or provider lyrics, playlists, captions, artwork,
visual settings, custom backgrounds, and User FX presets are not sent through
the gateway. The gateway has no analytics, advertising, listening-history, or
general user database. It retains only the minimum isolated official CLI state
needed for an active login and removes it on logout/expiry.
