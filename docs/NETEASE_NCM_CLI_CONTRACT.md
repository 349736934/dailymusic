# Official `ncm-cli` Contract for Daily Music

Last inspected: 2026-08-30

## 2026-08-30 authenticated enrolled-application command audit

The final allowed dynamic-command checkpoint ran through the canonical
production gateway after a real account completed official QR authorization.
The encrypted private CLI runtime restored as authenticated. The gateway
returned command names and Boolean capability results only; it returned no
account content, identifiers, titles, URLs, credentials, provider state files
or raw help text.

The authenticated official command tree contained:

```text
play pause resume stop next prev seek volume queue state
login logout configure upgrade config cloudupload cloud diag
```

It did not contain `search`, `playlist`, `user`, `recommend`, `song`, `album`,
`liked`, `history`, `lyric`, or `track`. Consequently the exact help-gated
parser enabled zero content operations and zero non-authentication capabilities.
Authentication remained valid during the probe.

This closes the post-login dynamic-command question. For the currently enrolled
application and pinned official CLI 0.1.7, the public official runtime does not
expose a bounded content contract that Daily Music can use to load the user's
songs, playlists or albums. The official `play` command controls a configured
local player and does not return an authorized browser media source. Enabling
the requested library would require guessed commands or a private/unofficial
interface, both of which are prohibited.

## 2026-08-27 enrolled-application command audit

The contract was rechecked against Node.js 24.13.1, the npm registry, the
installed package, and the existing canonical Vercel project's Preview
credentials. The secret values remained inside the protected Vercel Function;
the audit returned only bounded, redacted command help and the temporary audit
function was removed from the source tree immediately afterward.

```text
npm registry latest: @music163/ncm-cli 0.1.7
installed dependency: @music163/ncm-cli 0.1.7
executable version: 0.1.7
```

The credential-free local executable rejected `--help`, `commands`, and every
requested command-specific help probe before parsing because no API key was
configured. With the enrolled application's server-side App ID/private key,
`ncm-cli --help`, `ncm-cli commands`, and `ncm-cli login --help` succeeded.
The resulting command tree contained QR authentication, logout, configuration,
local-player control, queue/state, cloud upload/download, TUI, and diagnostics.
It did **not** register `search`, `playlist`, `user`, `recommend`, or `song`.
Running each missing name with `--help` returned the top-level help rather than
a command-specific contract.

This is a verified pre-login contract result for the enrolled application, not
an inference from the README. The README's feature list does not supply the
missing parameter or JSON response schemas. The permitted authenticated
follow-up is recorded above and exposed no content commands. Daily Music keeps
profile/library/search/recommendation/lyrics/metadata/browser-playback
capabilities false and performs no guessed command invocation.

## Package identity

- Package: `@music163/ncm-cli`
- Exact version inspected: `0.1.7`
- Node requirement: `>=18.0.0`
- Published executable: `ncm-cli -> dist/index.js`
- Published JavaScript entry: `dist/index.js`
- Public `exports`: none
- Type declarations: none
- Supported integration surface: command-line executable

The package tarball contains `README.md`, `dist/index.js`,
`dist/tui/cli.js`, and `package.json`. The executable bundles implementation
details, but it does not expose a documented programmatic API. Daily Music must
therefore treat the official CLI as an external process and must not import,
copy, or reimplement its private internals.

## Verified command surface

The following commands and flags were observed from the installed 0.1.7
executable or the official `NetEase/skills` repository:

```text
ncm-cli --version
ncm-cli --output <human|json>
ncm-cli configure
ncm-cli config set <key> <value>
ncm-cli config get <key>
ncm-cli config list
ncm-cli login --check --output json
ncm-cli login --background --output json
ncm-cli logout --output json
ncm-cli commands
```

The official skill documents `login --background` as the QR authorization flow
and `login --check` as the login-state check. Version 0.1.7 defaults command
output to JSON, accepts an explicit `--output json` flag, and documents active
token renewal through `login --check`.

Without configured credentials, even general help and the dynamic command tree
fail closed with API-key guidance. With isolated test-only configuration,
`login --check --output json` returned this safe unauthenticated shape:

```json
{
  "success": false,
  "message": "未登录，请执行 ncm-cli login 完成登录"
}
```

`logout --output json` returned a JSON object containing a Boolean `success`
and a human message. Production account QA then observed one official
`163cn.tv` login URL and an authenticated `login --check` result after the user
confirmed the QR in the NetEase app. That result did not contain stable profile
identity fields, and no separate reliable scanned-state payload or dynamic
content command was established. Production parsing therefore remains strict
but shape-tolerant: it accepts exactly one safe official login URL, rejects
malformed or ambiguous output, and does not claim profile or discovery.

## Configuration and state

An isolated run created these files beneath the CLI user's home directory:

```text
.config/ncm-cli/credentials.enc.json
.config/ncm-cli/cache/manifest.json
.config/ncm-cli/update-check.json
.config/ncm-cli/app.log
.netease_mcp_device.json
```

Only safe structural metadata was inspected. `credentials.enc.json` contained
the keys `data` and `iv`; `.netease_mcp_device.json` contained `deviceId` and
`createdAt`. No credential, device identifier, token, cookie, or file content is
recorded in this document.

The package exposes no documented session serialization API. Its supported QR
flow uses filesystem-backed state. Daily Music allocates a private CLI home per
gateway session. A persistent host keeps that home in its contained state root;
Vercel restores and checkpoints only bounded allowlisted CLI config/device
files through an encrypted private Blob. The browser cookie contains only an
opaque, gateway-signed runtime identifier and never raw CLI state.

## Selected adapter

Daily Music uses a narrow CLI wrapper with these rules:

- invoke the pinned local executable with `spawn` or `execFile`, never a shell;
- allow fixed commands and flags only;
- configure `appId` and `privateKey` from server environment variables while
  discarding configuration output;
- use a private per-session CLI home under an allowed persistent directory or
  reconstruct it from a bounded encrypted private Blob;
- bound stdout/stderr, execution time, request rate, and authorization lifetime;
- normalize only `pending`, `scanned`, `authorized`, `expired`, and `failed`;
- generate a QR image only from one validated official HTTPS authorization URL;
- redact secrets, authorization URLs, tokens, cookies, device identifiers, and
  private paths from errors and logs;
- remove a session directory only after validating that it is a direct child of
  the configured state root.

## Serverless compatibility decision

Vercel Functions do not provide a durable per-session filesystem. Daily Music
therefore treats `/tmp` as disposable: before each official command it restores
an AES-256-GCM snapshot from private Vercel Blob, and after each state-changing
command it conditionally checkpoints the bounded allowlist. Snapshot keys are
runtime-bound with HKDF-SHA-256 derived from `SESSION_SECRET`; logs,
diagnostics, traversal, symlinks, duplicate paths, and oversized inputs are
rejected. The official background login worker receives a one-time key in its
child environment. Daily Music captures that key only into the private CLI home,
includes it in the encrypted snapshot, and uses it only to resume the same
official CLI background command before `login --check` in a later invocation.
It is never returned to Chrome or logged. Missing Blob configuration keeps
authentication false.

## Evidence-based capability state

| Capability | 0.1.7 evidence | Daily Music production state after live QA |
| --- | --- | --- |
| Authentication | Official QR/background, check, and logout passed with a real account | Enabled only for the exact production extension origin with encrypted private Blob state |
| Profile | Authenticated command tree has no `profile` or `user` command | Blocked by the verified official runtime |
| Search | Authenticated command tree has no `search` command | Blocked by the verified official runtime |
| Playlists | Authenticated command tree has no `playlist` command | Blocked by the verified official runtime |
| Liked songs | Authenticated command tree has no liked/library command | Blocked by the verified official runtime |
| Saved albums | Authenticated command tree has no `album` command | Blocked by the verified official runtime |
| Recommendations | Authenticated command tree has no `recommend` command | Blocked by the verified official runtime |
| Recent history | Authenticated command tree has no `history` command | Blocked by the verified official runtime |
| Lyrics | Authenticated command tree has no `lyric` data command | Blocked by the verified official runtime |
| Browser playback | CLI controls a local player | Disabled; local CLI playback is not browser streaming authorization |

Album metadata, artist metadata, and translated lyrics are now explicit
capability keys in both the Chrome provider model and gateway model. They are
false by default and remain false in production because no corresponding
enrolled command contract has been observed.

## Official references

- <https://github.com/NetEase/skills>
- <https://github.com/NetEase/skills/blob/master/ncm-cli-setup/SKILL.md>
- <https://github.com/NetEase/skills/blob/master/netease-music-cli/SKILL.md>
- <https://www.npmjs.com/package/@music163/ncm-cli>
