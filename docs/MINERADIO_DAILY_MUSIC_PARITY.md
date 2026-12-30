# MineRadio to Daily Music browser parity

Date: 2026-08-29  
Daily Music source: `feature/automatic-captions` at `3771410` plus the active
NetEase QR diagnostics  
MineRadio donor: `4e17cd8b76806311921c2d21477cb14c220c2eae`

## Scope and method

This matrix compares the authoritative Daily Music Chrome source with the
actual MineRadio donor. The donor is authoritative for presentation and
interaction ideas. Daily Music remains authoritative for Chrome architecture,
local data, Google Sync, captions, security, and current bug fixes. Provider
networking is accepted only when an official provider contract proves the
operation and the enrolled application has the required capability.

The audit traced the donor HTML, CSS, module loader, all modules under
`public/js/modules`, Electron/preload boundaries, provider routes, persistence,
tests, and assets. It then traced the generated Chrome build back to
`chrome-extension-src`, shared `public` modules, and the build pipeline.

Status vocabulary:

- **PRESERVED**: present and browser-compatible in Daily Music.
- **PARTIALLY PRESERVED**: present, but missing a safe browser surface or a
  provider-capability path.
- **MISSING**: browser-compatible donor behavior not currently surfaced.
- **DESKTOP-ONLY**: requires Electron, Windows, Node process/filesystem, global
  media keys, or OS window controls.
- **REQUIRES PROVIDER**: architecture exists, but data or behavior needs a
  verified official provider operation.
- **UNSAFE/LEGACY NETWORK IMPLEMENTATION**: donor transport is private,
  reverse-engineered, cookie-capturing, decrypting, or otherwise not eligible
  for the public extension.
- **NOT APPLICABLE TO CHROME**: the browser platform supplies a different
  supported behavior or deliberately has no equivalent.

## Functional parity matrix

| Area | Donor behavior/source | Daily Music state | Classification | 1.5.3 action or reason |
| --- | --- | --- | --- | --- |
| Core player | Shared audio element, Web Audio graph, seek, volume, transport, error recovery | Same shared modules are built into Chrome | PRESERVED | Regression-test local and authorized provider sources through one player. |
| Play/pause/next/previous | Player controls and queue actions | Present | PRESERVED | No replacement player. |
| Seek and progress | Progress/seek module | Present | PRESERVED | Verify provider playback never bypasses it. |
| Volume and analyser | Shared audio graph controls | Present | PRESERVED | Keep the same analyser and FX input. |
| Queue | Provider-qualified queue records, shuffle/repeat, snapshot and recovery | Present with normalized provider IDs | PRESERVED | Add explicit mixed-provider tests and unavailable-track handling. |
| Queue persistence | Donor snapshots and local state | Local queue restoration exists | PARTIALLY PRESERVED | Preserve local restart behavior; remote ephemeral playback URLs must never persist. |
| Gapless/CueField automix | Shared playback modules | Source is retained in Chrome | PRESERVED | Browser QA remains capability-driven. |
| Main search UI | Search bar, history, mode tabs, result actions | Local search is preserved; selected remote provider is supported indirectly | PARTIALLY PRESERVED | Add All/Local/provider tabs to the main surface and reuse provider search controller. |
| Concurrent search | Donor merges provider calls with many provider branches | Provider-neutral controller already isolates failure and preserves sections | PRESERVED | Wire it to main search and preserve user text byte-for-byte. |
| Search history | Local storage, chips, clear action | Present | PRESERVED | Search-provider selection becomes part of query context, not user content. |
| Podcast search | Donor server and podcast UX | No approved browser provider source | REQUIRES PROVIDER | Keep existing UI dormant; do not fake results. |
| Account entry | Donor login/user modal entry | Permanent Chrome Account entry exists | PRESERVED | Keep discoverable in Simple Mode. |
| Account layout | Original dark/glass two-column provider selector, detail panel, QR area and actions | Similar replacement UI exists, but branding/copy/order differs | PARTIALLY PRESERVED | Restore actual donor proportions/copy/interaction cues and rebrand MR/MINERADIO to DM/DAILY MUSIC. |
| Account animations | Drawer/modal transitions and selection treatment | Basic modal transitions exist | PARTIALLY PRESERVED | Restore browser-safe opacity/transform transitions; honor reduced motion. |
| Account switching | Provider selection changes detail surface | Present | PRESERVED | Provider view selection must not replace Local as the default library provider. |
| Multi-account provider state | Independent provider status | Registry supports concurrent providers | PRESERVED | Registry is sole authority; legacy globals stay compatibility mirrors only. |
| Google account | Not a donor music provider | Optional Drive appData sync is implemented | PRESERVED | Keep separate Google Sync card and minimum `drive.appdata` scope. |
| NetEase login | Donor private API/cookie/Electron flows | Official `@music163/ncm-cli` gateway QR flow exists but live serverless completion is not yet reliable | PARTIALLY PRESERVED | Fix the official QR state handoff; no cookie/private endpoint fallback. |
| NetEase profile | Donor private login-status API | Provider contract exists; official enrolled command not proven | REQUIRES PROVIDER | Keep capability false until exact post-login official command/output passes. |
| NetEase search | Donor private `cloudsearch` | Generic UI/contract exists; official command not proven | REQUIRES PROVIDER | Keep false until official post-login command inventory proves it. |
| NetEase playlists/liked | Donor private playlist/like APIs | Generic library surfaces exist; official commands not proven | REQUIRES PROVIDER | Capability-gated only. |
| NetEase recommendations/history | Donor private discovery/scrobble routes | Generic models can carry them; no official contract | REQUIRES PROVIDER | Do not implement guessed commands. |
| NetEase lyrics | Donor private lyric routes | Authorized-provider lyric resolver boundary exists | REQUIRES PROVIDER | Enable only after exact official lyric contract. |
| NetEase playback/quality | Donor private media URL and entitlement probes | Typed playback contract exists; official browser playback not proven | REQUIRES PROVIDER | Keep false; local CLI player control is not browser streaming authorization. |
| NetEase donor transport | `NeteaseCloudMusicApi`, cookies, Electron partitions | Not present in Chrome | UNSAFE/LEGACY NETWORK IMPLEMENTATION | Never port. |
| Qishui portal | Donor account nodes and several networking modes | Coming Soon zero-network descriptor | PARTIALLY PRESERVED | Add official-capability portal with truthful scope/configuration state. |
| Qishui home recommendations | Donor contains an official OpenAPI path mixed with unsafe fallbacks | Not in Chrome | MISSING | Implement only official `POST /api/luna/v1/platform/feed/song-tab/` through an isolated gateway when the app has the approved scope. |
| Qishui related songs | Donor contains an official OpenAPI path mixed with unsafe fallbacks | Not in Chrome | MISSING | Implement only official `POST /api/luna/v1/platform/feed/related-media/`. |
| Qishui login/profile | Donor mixes Douyin OAuth, Passport QR and cookie state | No documented Qishui end-user account/profile contract for this extension | REQUIRES PROVIDER | Show “app capability connection,” not a fake user login. |
| Qishui playlists/liked/search/history | Donor uses private PC/web/vehicle APIs | Absent | UNSAFE/LEGACY NETWORK IMPLEMENTATION | Keep unavailable; official catalog currently documents none of these operations. |
| Qishui lyrics/playback | Donor reads private payloads and decrypts protected samples | Absent | UNSAFE/LEGACY NETWORK IMPLEMENTATION | No decryption/private calls. Only enable a playback source if an official response contract and live entitlement test prove it. |
| QQ Music provider | Donor cookie capture and undocumented APIs | Disabled zero-network entry | UNSAFE/LEGACY NETWORK IMPLEMENTATION | Keep visible Coming Soon, zero permissions and zero requests. |
| Kugou provider | Donor cookies, signing salts and unofficial gateways | Presentation-only Coming Soon entry | UNSAFE/LEGACY NETWORK IMPLEMENTATION | Keep visible Coming Soon, zero permissions and zero requests. |
| Spotify provider | Donor browser-incompatible localhost/token persistence | Existing official read-only PKCE/gateway architecture | PRESERVED | Retain as an optional additional provider; requested primary order stays NetEase/Qishui/QQ/Kugou. No Spotify playback. |
| Local Music | Donor filesystem library | IndexedDB/file-handle provider works offline | PRESERVED | Remains default and independent of every remote provider. |
| File import | Drag/drop and picker | Present, with stable imported-track selection | PRESERVED | Regression-test selection/play of the new stable ID. |
| Folder import/reconnect | Desktop filesystem scanning | Browser File System Access adapter exists | PRESERVED | Preserve tombstones and never autoplay on reconnect. |
| Track deletion | Donor removes records/filesystem references | IndexedDB tombstones prevent resurrection | PRESERVED | Re-test refresh, reconnect and explicit re-import. |
| Local playlists | Donor playlist storage and shelf surfaces | Present | PRESERVED | Remote playlists remain provider-owned read models. |
| Playlist panel/detail | Donor lazy lists and detail | Present for local; generic provider library/detail controller exists | PARTIALLY PRESERVED | Wire official provider records only when capability is true. |
| Liked music | Donor provider branches | Generic capability surface exists | REQUIRES PROVIDER | Local/Spotify behavior preserved; NetEase/Qishui require official proof. |
| Listening history/stats | Donor local stats plus remote branches | Local listen stats modules preserved | PARTIALLY PRESERVED | Keep local-only history; remote history appears only if officially exposed. |
| Home/discovery | Donor discovery cards, daily recommendations and weather | Browser-safe home and local recommendation surfaces remain | PARTIALLY PRESERVED | Feed verified provider recommendation sections without replacing the Home system. |
| Albums/artists | Donor detail and search actions | Shared detail UI remains; provider models carry normalized metadata | PARTIALLY PRESERVED | Render only supplied official data and provider links. |
| Comments | Donor provider-private comments | No safe Chrome provider contract | REQUIRES PROVIDER | Not enabled; comments are nonessential parity when no official interface exists. |
| Song detail | Donor track actions/details | Present | PRESERVED | Hide provider writes and quality actions unless capabilities prove them. |
| Album detail | Donor metadata view | Present but remote data-gated | PARTIALLY PRESERVED | Provider-neutral rendering, no guessed backfill. |
| Quality selector | Donor local and private provider tiers | Local/browser codecs preserved | PARTIALLY PRESERVED | Remote tiers appear only from verified entitlement/playback contracts. |
| Lyrics rendering | 3D/stage/plain lyrics modes | Preserved and centrally localized | PRESERVED | Provider lyrics enter the existing resolver; user lyrics win. |
| Lyrics resolution | Embedded, sidecar and remote sources | Priority resolver, matching and alignment present | PRESERVED | Authorized remote lyrics remain excluded from Google Sync. |
| Caption generation | Not complete in donor | Local WebGPU/WASM caption subsystem exists | PRESERVED | No provider integration may reset it. |
| Caption persistence | Browser local cache | Present | PRESERVED | Audio/provider content is never synced. |
| Shelf/3D library | Donor 3D shelf and content manager | Preserved | PRESERVED | Provider tracks use source-qualified records in the same shelf. |
| Visual console | Donor FX console/workspace | Preserved in Chrome | PRESERVED | Permanent Visuals entry survives Simple Mode. |
| Nine visual presets | Emily, Tunnel, Planet, Void, Vinyl, Galaxy, Skull, Topography, Workshop | All nine semantic IDs/assets and numeric compatibility present | PRESERVED | Build check plus real-audio forward/backward runtime QA. |
| Visual customization | Donor control system | 33 browser controls and categories preserved | PRESERVED | No provider-specific visualizer. |
| User FX Archive | Save/load/import/export/rename/delete | Preserved with local persistence | PRESERVED | Regression-test restart while remote provider features are enabled. |
| Artwork/custom covers | Donor artwork and local overrides | Preserved | PRESERVED | Provider artwork URLs remain metadata; custom background media stays local. |
| Beat/audio analysis | Donor worker/cache/analyser | Preserved for local/authorized URL sources | PRESERVED | Never claim analysis for remote-control/SDK audio that does not enter the graph. |
| Hotkeys | Donor local/global hotkeys | In-app browser hotkeys preserved | PARTIALLY PRESERVED | OS-global hotkeys are desktop-only. |
| Media keys | Electron global shortcut integration | Browser in-page behavior only | DESKTOP-ONLY | MV3 cannot install arbitrary global OS shortcuts at runtime. |
| Fullscreen | Electron window fullscreen and browser fullscreen | Browser Fullscreen API path retained | PARTIALLY PRESERVED | Hide Electron-only window actions. |
| Window controls/overlay | Electron minimize/maximize/close/always-on-top | Hidden in Chrome | DESKTOP-ONLY | No browser equivalent. |
| Native file paths | Electron filesystem paths and watchers | File handles/IndexedDB replace them | NOT APPLICABLE TO CHROME | Do not expose paths or Node APIs. |
| Wallpaper Engine | Desktop integration/library | Source remains desktop-only and Chrome controls are hidden | DESKTOP-ONLY | Preserve browser-compatible backgrounds only. |
| Windows installer/update | NSIS, Electron updater, desktop update preview | Chrome Web Store updates | NOT APPLICABLE TO CHROME | Store controls distribution. |
| Startup restoration | Donor queue/UI state restoration | Local state restored without autoplay | PRESERVED | Language/provider restoration must not change playback state. |
| Playback resume | Donor snapshot position | Local browser persistence present | PRESERVED | Remote expiring URLs are resolved again, never stored. |
| Language switching | Donor mainly Chinese | Central en-US/zh-CN runtime in Chrome | PRESERVED | Live switch cannot rebuild audio, queue, captions, lyrics, visual, or account provider state. |
| Static/dynamic localization | Donor hard-coded Chinese in many paths | Central dictionaries and render-point audit exist | PARTIALLY PRESERVED | Add all new Account/provider/search strings with exact parity; never translate user/provider content. |
| Responsive behavior | Donor desktop-first modal/layout | Chrome account CSS has responsive breakpoint | PARTIALLY PRESERVED | Restore original proportions on large screens and usable stacked layout on narrow screens. |
| MV3 CSP/security | Donor permits Node/Electron and private backend | Strict generated MV3 build | PRESERVED | No remote executable code, inline handlers, secrets or unapproved origins. |

## Parity conclusion

Daily Music already retains nearly all browser-compatible visual, player,
queue, local-library, customization, lyrics, caption, and shelf systems because
the Chrome build reuses the shared MineRadio modules. The largest presentation
gap is the Account experience; the largest behavior gap is connecting the main
search/library surfaces to the provider registry. Remote content gaps are not
code-parity defects when the donor implementation depends on private endpoints.
They remain truthful provider limitations until an official operation is
verified.

The 1.5.3 restoration therefore changes shared source only where the shared UI
or player boundary genuinely owns the behavior, keeps Chrome-specific account,
transport, permissions, and provider adapters in `chrome-extension-src`, and
keeps `chrome-extension/` generated.
