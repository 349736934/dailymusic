# MineRadio NetEase Gateway

This is the small, server-side boundary for MineRadio Local's optional official
NetEase integration. It is not a general-purpose proxy. It accepts only the
fixed `/api/netease/*` operations implemented in `src/app.js`.

The extension never receives `NETEASE_PRIVATE_KEY`. The gateway keeps developer
credentials in deployment environment variables, seals short-lived session
state in an HttpOnly cookie, validates an exact Chrome extension origin, checks
CSRF on state changes, bounds input, rate-limits requests, and redacts logs.

Manifest V3 service-worker fetches may omit the standard `Origin` header. The
extension therefore adds its exact `chrome-extension://<id>` in
`X-MineRadio-Extension-Origin`; the gateway accepts that attestation only when
`Origin` is absent and only when it exactly matches the configured allowlist.
A nonempty mismatched web `Origin` is always rejected. This header is not
treated as authentication: optional Chrome host permission, sealed session
state, CSRF, validation, timeouts, and rate limits remain independent layers.

## Current production behavior

The gateway pins the official `@music163/ncm-cli` 0.1.7 executable and wraps
only `configure`, `login --background`, `login --check`, and `logout` through a
fixed, shell-free adapter. A local QR encoder converts the one validated
official HTTPS authorization URL into a data image; the URL, CLI output, tokens,
and filesystem state are never returned to Chrome. Authentication is available
on a persistent Node host or through the Vercel private-Blob runtime. Vercel
restores a bounded AES-256-GCM encrypted CLI-state snapshot into an isolated
`/tmp` home for each official command and checkpoints it back to private Blob;
correctness never relies on a warm function. All discovery and playback
capabilities remain false until their exact official JSON contracts are
verified.

The deterministic mock client supports automated tests without contacting
NetEase. There are no private endpoints, cookie scraping, client impersonation,
or playback bypasses.

## Environment

Copy `.env.example` into your deployment platform's secret configuration and
replace every placeholder there. Never commit a populated `.env` file.

- `NETEASE_APP_ID`: official application identifier.
- `NETEASE_PRIVATE_KEY`: server-side private key.
- `ALLOWED_EXTENSION_ORIGINS`: comma-separated exact `chrome-extension://` origins.
- `SESSION_SECRET`: at least 32 random characters used to derive the session key.
- `NETEASE_CLI_RUNTIME`: `persistent` or `vercel-blob`.
- `NETEASE_CLI_STATE_DIR`: absolute durable private directory for persistent mode only.
- `BLOB_STORE_ID`: Vercel-managed private Blob store connection for `vercel-blob` mode.
- `VERCEL_OIDC_TOKEN`: supplied by Vercel through invocation context and resolved by
  `@vercel/blob`; it is not copied into application configuration.
- `PORT` and `HOST`: optional Node adapter settings.

## Commands

```bash
npm test
npm start
```

`GET /health` and `GET /api/health` return only `{"status":"ok"}`.
`startNodeServer` supports a persistent host. The Vercel Functions adapter is a
supported login host only when the official executable, server credentials,
exact origin, connected private Blob store, and request-scoped OIDC identity are
all available; otherwise authentication fails closed.

See `../docs/NETEASE_GATEWAY_DEPLOYMENT.md` for the production enrollment and
deployment sequence. That guide will remain truthful about which official
capabilities are verified; full-track playback stays disabled unless NetEase
explicitly approves and a live test confirms it.
