# NetEase Chrome 1.4 Audit

## Decision

MineRadio Local 1.4 must not port the desktop NetEase transport into the Chrome
extension or the new gateway. The desktop implementation is useful only as an
inventory of product behavior that may be requested from the official API after
each capability is independently verified.

The approved 1.4 boundary is:

```text
Chrome extension -> MineRadio HTTPS gateway -> official NetEase Cloud Music API
```

Only the gateway may read `NETEASE_APP_ID` and `NETEASE_PRIVATE_KEY`. The
extension never receives the private key.

## Desktop implementation inspected

The desktop app imports `NeteaseCloudMusicApi` directly in `server.js`. The
imported operations include search, QR login, login status, account/profile,
user playlists, liked-list access, playlist detail, lyrics, and playback URL
resolution. It exposes those operations through a local Node HTTP server under
routes including:

- `/api/search`
- `/api/login/qr/key`, `/api/login/qr/create`, `/api/login/qr/check`
- `/api/login/status`, `/api/logout`
- `/api/user/playlists`, `/api/playlist/tracks`
- `/api/song/like/check`, `/api/song/like`
- `/api/lyric`, `/api/song/url`

The desktop process persists the NetEase cookie in `./.cookie`. Authentication,
account, playlists, lyrics, and playback requests pass that cookie into the
third-party package.

The installed `NeteaseCloudMusicApi` request layer depends on Node-only and
private-protocol behavior:

- CommonJS, Axios, `http.Agent`, `https.Agent`, proxy agents, and tunnels;
- filesystem/path access for an anonymous token;
- synthesized `Cookie` and `User-Agent` headers;
- `weapi` / `eapi` encryption and private URI rewriting;
- client signing and package-owned request impersonation details.

Those are not official Chrome extension APIs and are incompatible with the
approved public-store security model. The desktop QR flow also yields the
third-party package's session cookies, not the official developer authorization
contract required by 1.4.

## What must not be ported

The Chrome edition and gateway must not copy or wrap:

- `NeteaseCloudMusicApi` modules or their private routes;
- `.cookie` persistence or manual cookie import;
- browser-cookie extraction or the Chrome `cookies` permission;
- private `weapi` / `eapi` encryption paths;
- desktop/mobile client impersonation;
- VIP, membership, grey-song, region, payment, or DRM bypass logic;
- a generic arbitrary-URL proxy;
- a required localhost or companion process.

If an old desktop feature is absent from the official developer platform, the
corresponding 1.4 capability remains unavailable.

## Official evidence inspected

The official [`NetEase/skills`](https://github.com/NetEase/skills) repository
requires developer enrollment and an API key containing `appId` and
`privateKey`. Its setup guide points to the
[NetEase Cloud Music developer platform](https://developer.music.163.com/st/developer/apply/account?type=INDIVIDUAL),
requires Node.js 18+, configures `@music163/ncm-cli`, and performs account login
through `ncm-cli login --background`.

The official CLI skill documents login checks, song search, playlist creation,
track visibility, encrypted/original track identifiers, queue/play actions, and
the rule that command parameters must be taken from the installed command tree
rather than guessed. The official repository overview also lists song/playlist/
album search, playlist management, daily recommendations, user information, and
liked-playlist preference analysis.

The public material does not publish enough stable endpoint/scope detail to
implement a hosted HTTP adapter without an enrolled developer account. It also
does not prove that an independent Chrome extension may receive a full-track
media URL or select audio quality. CLI playback through a configured local
player is not treated as proof of third-party browser streaming rights.

## Chrome-owned integration points

The existing 1.3 provider registry and LocalMusicProvider are the correct
starting boundary. Version 1.4 adds normalized provider identity, capability
checks, a service-worker gateway transport, NetEase UI, and mixed queues. Local
Music stays the default and never awaits the gateway.

Chrome-specific behavior belongs in `chrome-extension-src/`. The only shared
runtime change permitted for provider playback is a fallback-safe preflight
hook before the current queue/player state is mutated. Desktop behavior remains
unchanged when that hook is absent.

## Credential-free implementation boundary

Without production credentials, MineRadio can implement and test:

- normalized provider models and capability state;
- exact optional-host-permission build logic;
- service-worker request allowlists;
- NetEase provider/account/search/playlist UI state machines;
- mixed local/NetEase queues and unavailable-playback behavior;
- a secure gateway router, sessions, validation, origin/CSRF/rate limits,
  redaction, timeouts, retry, and request deduplication;
- an injected mock official client for deterministic tests and Chromium QA;
- deployment, privacy, and Web Store documentation.

The live official client methods remain fail-closed until the developer portal
provides the exact endpoint, scope, request/response schema, and approved
account limitations. No private API is substituted to make a mock capability
look complete.

