# NetEase Official Capability Matrix

Last reviewed: 2026-08-30

## Status definitions

- **verified**: explicitly demonstrated by current official NetEase developer
  tooling or official NetEase documentation.
- **unverified**: plausible or indirectly visible, but the public official
  material does not establish the gateway endpoint/scope and MineRadio use.
- **unavailable**: the approved developer account/portal states the operation
  is not offered. No capability has this status before enrollment.
- **blocked_by_provider**: official material may advertise the user-facing
  feature, but the pinned official interface and enrolled evidence do not prove
  a stable, bounded JSON command/output contract suitable for this gateway.

“Verified” here does not enable a production gateway operation by itself. Every
row remains disabled by default until the MineRadio developer application has
valid server-side credentials and the enrolled portal confirms the exact scope
and request/response contract.

## Matrix

| Capability | Status | Official endpoint or tool | Required scope | Authentication | Account requirement | Limitations | Enabled by default |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Authentication | verified | `@music163/ncm-cli` 0.1.7: `login --background`, `login --check`, `logout` with JSON output | Portal credentials required | Developer API key plus user QR authorization | NetEase account and enrolled developer application | Real QR, independent encrypted-Blob restore, and logout passed on 2026-08-26 | conditional |
| Profile | blocked_by_provider | Login check may include safe account fields | Portal verification required | User authorization | Authorized NetEase account | Login may return optional safe display fields, but no independent stable profile command/output contract exists | false |
| Search | blocked_by_provider | Official skills advertise song/playlist/album search | Portal verification required | Official CLI configuration; account requirement unverified | Enrolled application | The official skill requires a runtime-generated command tree and says parameters must not be guessed; exact bounded JSON schema is unpublished | false |
| Playlists | blocked_by_provider | Official skills advertise playlist management | Portal verification required | User authorization for personal operations | Authorized NetEase account | Exact read-only command, paging, ownership, and JSON schema remain unpublished | false |
| Playlist details | blocked_by_provider | Official skills advertise playlist operations | Portal verification required | User authorization | Authorized NetEase account | Exact read-only track-list command, paging, and JSON schema remain unpublished | false |
| Liked songs | blocked_by_provider | Official assistant material references red-heart data | Portal verification required | User authorization | Authorized NetEase account | No stable standalone read-only command/output contract is published | false |
| Saved albums | blocked_by_provider | No authenticated official `album` command is registered for the enrolled application | Portal verification required | User authorization | Authorized NetEase account | The live post-login command tree exposes no saved-album read operation | false |
| Recommendations | blocked_by_provider | Official skills advertise daily recommendations | Portal verification required | User authorization | Authorized NetEase account | Exact command/output, personalization, and retention contract remain unpublished | false |
| Recent/listening history | blocked_by_provider | No authenticated official `history` command is registered for the enrolled application | Portal verification required | User authorization | Authorized NetEase account | No history data is requested, returned, cached or logged | false |
| Lyrics | blocked_by_provider | Official CLI/TUI advertises synchronized lyric display | Portal verification required | Unknown until exact command is verified | Enrolled application | Display support is not a stable authorized gateway data contract | false |
| Artwork | blocked_by_provider | No stable public operation identified | Portal verification required | Unknown until portal verification | Unknown until portal verification | Artwork embedded in another response does not authorize a separate operation | false |
| Track metadata | blocked_by_provider | Official material describes search result metadata | Portal verification required | API key and official CLI login | Enrolled application | Exact bounded JSON schema was not published or live-verified for this application | false |
| Playback URL | blocked_by_provider | Official `ncm-cli play` controls a configured local player; no public media-URL operation verified | Portal verification required | User authorization and account entitlements | Authorized account; region/rights apply | Local CLI playback is not proof that Daily Music may receive a browser media URL | false |
| Full-track playback | blocked_by_provider | Official CLI playback through `mpv` or the NetEase app | Portal verification required | User authorization and account entitlements | Authorized account with rights to the track | Third-party Chrome delivery, entitlement, territory, expiry, content type, and Web Audio/CORS rights are not established | false |
| Audio quality selection | blocked_by_provider | No stable public Daily Music-compatible operation identified | Portal verification required | User authorization and account entitlements | Authorized account; quality/region/membership rights apply | No quality is requested or enabled until the portal explicitly authorizes it | false |

## Official sources

- [NetEase Agent Skills repository](https://github.com/NetEase/skills)
- [Official NetEase music CLI skill](https://github.com/NetEase/skills/blob/master/netease-music-cli/SKILL.md)
- [Official NetEase CLI setup skill](https://github.com/NetEase/skills/blob/master/ncm-cli-setup/SKILL.md)
- [NetEase Cloud Music developer enrollment](https://developer.music.163.com/st/developer/apply/account?type=INDIVIDUAL)
- [NetEase developer onboarding guide linked by the official repository](https://developer.music.163.com/st/developer/document?docId=9504d35aa41a47c6ac9830b2dbf48f94)
- [Official `@music163/ncm-cli` package](https://www.npmjs.com/package/@music163/ncm-cli)

## 2026-08-27 one-at-a-time probe result

The pinned official package remains `@music163/ncm-cli` 0.1.7. Its README
advertises search, playlist management, recommendations, lyrics/TUI, and local
player control, but does not publish a stable JSON response schema for any of
those operations. The official `NetEase/skills` instructions require callers
to obtain the current dynamic command tree with `ncm-cli commands`, warn not to
guess parameters, and require enrolled App ID/private-key configuration before
commands can be inspected. The pinned executable also refuses even `--help` in
the credential-free probe when those values are absent.

That evidence is insufficient for a fixed public Chrome gateway contract. In
particular, local `mpv`/NetEase-app playback does not establish a legitimate
expiring browser media URL, content type, entitlement, territory, CORS, or Web
Audio contract. No private endpoint, donor transport, guessed parameter, or
mock result was substituted. Consequently no new route, capability, permission,
or provider UI was added, and every non-authentication flag remains false.

The follow-up enrolled-application probe ran in a protected Vercel Preview
Function so the existing App ID/private key never left the server environment.
With credentials configured, `--help`, `commands`, and `login --help` worked,
but the returned command tree contained no `search`, `playlist`, `user`,
`recommend`, or `song` command. Each of those `--help` probes fell back to the
top-level help. The audit deployment returned only redacted help text and its
temporary source was removed.

The remaining post-login check ran on 2026-08-30 after a real official QR
authorization. The authenticated tree contained only local-player transport,
queue/state, authentication, configuration, upgrade, cloud and diagnostics. It
contained no `search`, `playlist`, `user`, `recommend`, `song`, `album`,
`liked`, `history`, `lyric`, or `track` command. The help-gated parser therefore
enabled no content operation. This is a verified official-provider limitation
for the enrolled application, not an uncompleted test checkpoint.

Verification of the unchanged boundary: the NetEase gateway suite passed 88
tests with one intentional built-function runtime skip, and Vercel CLI 59.9.1
completed an isolated production build. No deployment or production status
change was made.

## Production enablement rule

For each operation, record the enrolled portal's endpoint/tool version, scope,
request/response schema, account restriction, and approval date before changing
its gateway capability to true. `playback` and `audioQuality` require explicit
MineRadio approval and a live account test. Absence of official proof keeps the
capability false; it never triggers an unofficial fallback.

## Effective 1.5.2/1.5.3 production flags

On a correctly configured persistent host or Vercel private-Blob runtime, only
`authentication` is true. Every other flag in the matrix is false. In any
runtime without the pinned executable, complete credentials, exact origin, and
an allowed private state adapter, every flag—including `authentication`—is
false. These states are enforced by gateway configuration and are not inferred
by the Chrome UI.
