# Daily Music Spotify gateway

This isolated gateway implements official Spotify Authorization Code with PKCE
and read-only profile, search, playlist, playlist-item, and saved-track metadata
access. It does not implement playback, audio download, lyrics, writes, email
access, or remote executable code.

The gateway is intentionally disabled until a real Spotify developer app,
exact Chrome Identity redirect, private Vercel Blob store, production gateway,
and account QA have all been completed. `SPOTIFY_VERIFIED_READ_ONLY=1` is the
last server-side capability gate and must not be set before that QA.

Tokens, PKCE verifiers, and OAuth state are stored only in AES-GCM encrypted
server-session records. The extension receives an opaque `HttpOnly` session
cookie, safe account metadata, and read-only catalog/library metadata.

## Local verification

```bash
npm ci
npm test
npm audit --omit=dev
```

See `../docs/SPOTIFY_GATEWAY_DEPLOYMENT.md` for the account and deployment gate.
