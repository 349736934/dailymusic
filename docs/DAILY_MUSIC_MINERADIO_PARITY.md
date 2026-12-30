# Daily Music versus MineRadio 2.1.0 parity

Date: 2026-09-07  
Daily Music product base: `feature/automatic-captions` at
`934a5c6a884ff77a9567e69ed67631a7a1632a29`  
MineRadio golden reference: `89c0d230c3f1f792e5d9639781ebbf724c4efbfe`
(`v2.1.0-1-g89c0d23`)  
Clean-port reference: `3e2d1c5806389994e6e9eb3c915245fb62559712`

## Scope and decision rules

Daily Music is the product. Its Manifest V3 shell, storage, Local Music,
captions, lyrics resolver, Google Sync, provider gateways, localization,
security, tests, packaging, and post-port bug fixes are authoritative. MineRadio
is the source of truth only for browser-compatible presentation and behavior
that Daily Music lacks. The clean-port is reference material and is never merged
wholesale.

The pinned MineRadio commit is locally intact. Its provider/login files and
`server.js` match the pinned blobs even though the upstream checkout contains
three later documentation-only commits. The current pinned account experience
is the provider-to-hub workflow with a collapsible authorization drawer. Older
Daily Music documents that describe a replacement two-column account center are
stale where they conflict with the pinned source.

Remote behavior is additionally bounded by an official provider contract. A
private desktop route is evidence of MineRadio UX, not authorization to ship the
transport in Chrome.

Classification vocabulary is the approved vocabulary from the correction:

- `ALREADY PRESENT`
- `PRESENT AND BETTER IN DAILY MUSIC`
- `PARTIAL`
- `MISSING`
- `NEEDS UI RESTORATION`
- `NEEDS STATE RESTORATION`
- `NEEDS PROVIDER ADAPTATION`
- `DESKTOP-ONLY`
- `UNSAFE LEGACY PROVIDER IMPLEMENTATION`
- `BLOCKED BY OFFICIAL PROVIDER CONTRACT`

## Shell, Home, and navigation

| Feature | MineRadio reference | Daily Music state | Classification | Required action |
| --- | --- | --- | --- | --- |
| Splash, Home shell, sidebar, player shell | `public/index.html`, shared CSS and `10-shell/*` | Shared source is packaged into the Chrome runtime with Daily Music splash branding | PRESENT AND BETTER IN DAILY MUSIC | Preserve shared structure and Chrome branding transform. |
| Home clock, hero, quote, quick cards, metrics, recent and next-up | `05-playback/03-home-discover-weather.js`, `03a-home-dashboard.js`, `04-home-empty-wallpaper.js`, `05-home-actions.js` | DOM and shared modules are present; Chrome substitutes Local data where remote data is unavailable | ALREADY PRESENT | Add headed parity and offline-empty-state coverage. |
| Provider Home recommendations | Provider branches in Home modules and `server.js` | Chrome hides the provider feed and uses Local content | PARTIAL; NEEDS PROVIDER ADAPTATION | Reveal provider sections only for a verified recommendation capability; never hide Local Home. |
| Main search shell and history | `public/index.html`, `05-playback/07-search.js` | Search/history remain; provider-aware controller exists but the stable product branch has integration regressions | PARTIAL; NEEDS STATE RESTORATION | Finish All/Local/capability tabs, cancellation, paging, and selected-source persistence. |
| Search results by song/album/artist/playlist | MineRadio result renderer and provider branches | Provider-neutral models and section controller exist; normal main-surface rendering is incomplete | PARTIAL; NEEDS UI RESTORATION | Use one polished result surface with source badges and qualified actions. |
| Search failure isolation | MineRadio merges provider branches | `provider-search.js` isolates provider errors/timeouts | PRESENT AND BETTER IN DAILY MUSIC | Preserve Local results when one remote provider fails. |
| Podcast search | MineRadio podcast routes/UI | No approved Chrome provider contract | BLOCKED BY OFFICIAL PROVIDER CONTRACT | Keep dormant or truthfully empty. |

## Account and provider presentation

| Feature | MineRadio reference | Daily Music state | Classification | Required action |
| --- | --- | --- | --- | --- |
| Permanent Account entry | `#user-btn`, login/user modals | One Chrome-owned accessible Account entry is permanent in Simple Mode | PRESENT AND BETTER IN DAILY MUSIC | Keep one entry and hide duplicate desktop modals only in Chrome. |
| Current account workflow layout | `#login-modal`, `08-account/01-login-modal-utils.js`, `03-login-modal-flows.js` | A pre-correction WIP ports the node graph but is not a green product checkpoint | PARTIAL; NEEDS UI RESTORATION | Selectively finish the pinned provider-to-hub graph, authorization drawer, responsive layout, focus, keyboard alternative, and reduced motion. |
| Daily Music branding | MineRadio uses MR/MINERADIO | Header is DM/DAILY MUSIC; WIP hub copy still says MR | PARTIAL; NEEDS UI RESTORATION | Every visible product mark becomes DM/DAILY MUSIC; internal compatibility keys stay unchanged. |
| Provider order | MineRadio persists provider ordering | Daily Music has an approved initial order but no presentation-order persistence | NEEDS STATE RESTORATION | Normalize a presentation-only order list against registered descriptors; never persist connection truth. |
| Connected-provider top summary | MineRadio top pill, visibility and order controls | No equivalent compact connected-account presentation | MISSING; NEEDS UI RESTORATION; NEEDS STATE RESTORATION | Restore a safe summary driven only by registry/Google state; show entitlement only when verified. |
| Provider selection versus login | MineRadio can authenticate immediately after graph connection | Daily Music separates inspect/select from the explicit login action | PRESENT AND BETTER IN DAILY MUSIC | Keep the two-step user-intent boundary. |
| Account/profile presentation | MineRadio avatar, nickname and membership badges | Safe normalized avatar/name/logout exist; general profile and verified badges are capability-gated | PARTIAL | Render only safe returned fields; never infer VIP status. |
| Explicit login lifecycle | MineRadio QR/login flows | NetEase provider models pending/scanned/authorized/expired/failed; UI lacks one shared full enum contract | PARTIAL; NEEDS STATE RESTORATION | Implement the approved explicit lifecycle and reject stale/duplicate polling responses. |
| Session restoration/logout | MineRadio stores provider-specific state | Daily Music gateway sessions and registry states are isolated | PRESENT AND BETTER IN DAILY MUSIC | Restore without autoplay; logout clears only that provider's volatile state. |
| Google account/sync card | Not a MineRadio music provider | Optional Drive `appDataFolder` sync is implemented | PRESENT AND BETTER IN DAILY MUSIC | Keep separate from music-provider identity and Local Music. |

## Provider capability matrix

| Provider feature | Daily Music state | Classification | Shipping rule |
| --- | --- | --- | --- |
| Local profile/library/search/playlists/playback/artwork/lyrics | Complete IndexedDB/file-handle provider | PRESENT AND BETTER IN DAILY MUSIC | Always available offline without an account. |
| NetEase QR authentication | Official `@music163/ncm-cli` 0.1.7 HTTPS gateway and encrypted portable state | PRESENT AND BETTER IN DAILY MUSIC; PARTIAL live regression | Preserve the secure gateway and prove phone-confirmed status leaves `waiting-for-scan` in the same session. |
| NetEase login-result identity | Safe optional account fields can be returned after authorization | PARTIAL | Treat as session display data, not a general profile capability. |
| NetEase profile | No enrolled official command proven | BLOCKED BY OFFICIAL PROVIDER CONTRACT | Capability remains false. |
| NetEase search, liked songs, playlists, albums, recommendations, history, lyrics, playback | Generic UI/contracts exist; authenticated official command tree exposed none | BLOCKED BY OFFICIAL PROVIDER CONTRACT | Do not copy private `NeteaseCloudMusicApi` routes or guess commands. |
| MineRadio NetEase transport | Cookies, private endpoints and Electron session assumptions | Excluded from Chrome | UNSAFE LEGACY PROVIDER IMPLEMENTATION | Never port; UX/state only. |
| Qishui account login/profile | MineRadio uses Passport/cookies/private desktop flows | Zero-network Coming Soon provider | UNSAFE LEGACY PROVIDER IMPLEMENTATION; BLOCKED BY OFFICIAL PROVIDER CONTRACT | No user login until an official end-user contract exists. |
| Qishui Home/related recommendations | Two official Douyin Open Platform paths are identifiable | No gateway or enrolled live capability is present | MISSING; NEEDS PROVIDER ADAPTATION; BLOCKED BY OFFICIAL PROVIDER CONTRACT | Implement fail-closed gateway boundary; enable only after official scope/configuration and live schema proof. |
| Qishui search/library/lyrics/playback | MineRadio private PC/web/vehicle APIs and decryption | Excluded | UNSAFE LEGACY PROVIDER IMPLEMENTATION | No private endpoint, cookie, signature or decryption fallback. |
| QQ Music | MineRadio private/cookie/signed APIs | Stable zero-network descriptor with false capabilities | UNSAFE LEGACY PROVIDER IMPLEMENTATION; BLOCKED BY OFFICIAL PROVIDER CONTRACT | Keep visible Coming Soon and make zero requests. |
| Kugou | MineRadio private/cookie/signing APIs | Presentation-only entry, not a uniform provider registration | MISSING; UNSAFE LEGACY PROVIDER IMPLEMENTATION | Add only a zero-network normalized stub for registry consistency. |
| Spotify read-only metadata | Existing Daily Music PKCE/gateway implementation | Present and playback false | PRESENT AND BETTER IN DAILY MUSIC | Preserve unchanged and capability-gated. |

## Library, detail, player, and queue

| Feature | Daily Music state | Classification | Required action |
| --- | --- | --- | --- |
| One audio element and Web Audio graph | Shared player/analyser/visual path is retained | ALREADY PRESENT | No provider-specific player. |
| Play/pause/next/previous/seek/volume/modes | Shared modules retained | ALREADY PRESENT | Add real-audio regression coverage around unavailable provider tracks. |
| Qualified track identity | `providerId`, `providerTrackId`, qualified `id` normalizers exist | PRESENT AND BETTER IN DAILY MUSIC | Extend collision fixtures to album/artist/playlist records. |
| Mixed queue presentation | Qualified records and shared queue insertion exist | ALREADY PRESENT | Add source badges, removal/reorder/current-row coverage. |
| Mixed-provider playback | Only Local currently has proven playable browser audio | PARTIAL; BLOCKED BY OFFICIAL PROVIDER CONTRACT | Metadata-only entries remain visibly unplayable; skip/recovery must preserve current audio. |
| Queue restart snapshot | Shared snapshot includes provider identity and omits obvious source fields | PARTIAL | Prove no object URL, expiring URL, token or header persists and re-resolve on use. |
| Local playlists and detail | IndexedDB CRUD and shared sidebar detail are wired | PRESENT AND BETTER IN DAILY MUSIC | Preserve exact keys/data and restart behavior. |
| Remote playlists in normal sidebar | Provider data appears only in Account discovery | MISSING; NEEDS UI RESTORATION | Feed approved remote read models into the same sidebar/detail UI without copying them into Local persistence. |
| Remote playlist pagination | Generic cursor/offset pages exist | PARTIAL | Exhaust all authorized pages with stable order, dedupe, cancellation and rate-limit handling. |
| Track detail | Shared modal plus Local/source/lyrics/caption state | ALREADY PRESENT | Normalize provider fields and hide unsupported actions. |
| Album detail data | UI exists but still calls desktop-relative `/api/album/*` | PARTIAL; NEEDS PROVIDER ADAPTATION | Route through provider album capability; block relative donor routes in Chrome. |
| Artist detail data | UI exists but still calls desktop-relative `/api/artist/*` | PARTIAL; NEEDS PROVIDER ADAPTATION | Route through provider artist capability; preserve local/static summary. |
| Remote write actions | MineRadio likes/collects through private routes | BLOCKED BY OFFICIAL PROVIDER CONTRACT | Hide until an explicit official write capability is proven. |
| Gapless and CueField AutoMix | Shared modules retained | ALREADY PRESENT | Browser/runtime QA only; do not replace. |

## Lyrics, captions, shelf, visuals, and settings

| Feature | Daily Music state | Classification | Required action |
| --- | --- | --- | --- |
| Lyrics stage, display modes, translation layout, timing offset | Shared MineRadio visual renderer plus Daily Music runtime | PRESENT AND BETTER IN DAILY MUSIC | Keep one renderer/state path. |
| Lyrics source priority | Embedded/sidecar/timed, authorized provider, captions, alignment | PRESENT AND BETTER IN DAILY MUSIC | Never overwrite valid timed lyrics or translate lyric/user text. |
| Plain-lyric alignment | Confidence threshold, monotonicity and coverage checks exist | PRESENT AND BETTER IN DAILY MUSIC | Retain no-fabrication behavior. |
| Automatic captions | Local Whisper assets, WebGPU with WASM fallback, cancellation/cache | PRESENT AND BETTER IN DAILY MUSIC | Keep local-only and out of Google Sync. |
| 3D shelf shell, camera, transitions and Local content | Shared shelf modules and Chrome controls retained | ALREADY PRESENT | Add headed pointer/keyboard/responsive tests. |
| Provider playlists on shelf | Remote libraries do not populate normal shelf collections | MISSING; NEEDS UI RESTORATION | Add provider-qualified read-only collections and provider-scoped cleanup. |
| Emily (numeric 0 / `emily`) | Present | ALREADY PRESENT | Preserve numeric mapping and stable ID. |
| Tunnel (1 / `tunnel`) | Present | ALREADY PRESENT | Preserve. |
| Planet (2 / `planet`) | Present | ALREADY PRESENT | Preserve. |
| Void (3 / `void`) | Present | ALREADY PRESENT | Preserve legacy migration. |
| Vinyl (4 / `vinyl`) | Present | ALREADY PRESENT | Preserve. |
| Galaxy (5 / `galaxy`) | Present | ALREADY PRESENT | Preserve. |
| Requiem/Skull (6 / `requiem`) | Present with verified 1,048,320-byte point asset | ALREADY PRESENT | Never silently substitute another preset. |
| Sonic Topography (7 / `sonic-topography`) | Present with lifecycle validation | ALREADY PRESENT | Preserve rollback on activation failure. |
| Sonic Workshop (8 / `sonic-workshop`) | Present with bundled local bridge/project | ALREADY PRESENT | Keep static, CSP-safe, single-load behavior. |
| Browser visual customization | 33 controls across visual/lyric/shelf/camera categories | PRESENT AND BETTER IN DAILY MUSIC | Preserve all browser-compatible controls and state. |
| User FX Archive | Save/load/import/export/rename/delete and legacy storage/share format | PRESENT AND BETTER IN DAILY MUSIC | Preserve user names byte-for-byte and restart persistence. |
| In-app hotkeys | Shared configuration/capture/conflict handling retained | ALREADY PRESENT | Test focus/modal/camera precedence. |
| Browser fullscreen | Browser path retained beside desktop path | PARTIAL | Verify rejection/recovery; keep Electron window actions hidden. |
| Wallpaper Engine, desktop lyrics windows, process/cache controls, OS-global hotkeys, tray/window/update behavior | Electron/Windows integrations | DESKTOP-ONLY | Document and hide only in Chrome; preserve desktop source. |

## Daily Music preservation boundaries

| Feature | Daily Music state | Classification | Non-regression rule |
| --- | --- | --- | --- |
| IndexedDB and storage migration | Versioned database/stores and stable keys | PRESENT AND BETTER IN DAILY MUSIC | Never rename casually; test upgrade from current product data. |
| Explicit file/folder import | Stable IDs, metadata, artwork and sidecars | PRESENT AND BETTER IN DAILY MUSIC | `importedTrackIds` selects the new playable import; no queue reset. |
| Persistent deletion | Atomic dependent-store cleanup plus fingerprint tombstone | PRESENT AND BETTER IN DAILY MUSIC | Refresh/reconnect cannot resurrect; explicit re-import clears only its tombstone. |
| Offline Local Music | Complete without network or any account | PRESENT AND BETTER IN DAILY MUSIC | No provider initialization may block it. |
| Google Drive appData sync | Optional minimum-scope merge with rollback | PRESENT AND BETTER IN DAILY MUSIC | Never sync audio, handles, paths, provider secrets/content, lyrics, captions, artwork or custom media. |
| Central en-US/zh-CN i18n | Runtime-safe dictionaries and narrow renderers | PRESENT AND BETTER IN DAILY MUSIC; PARTIAL current empty-state regression | Fix missing render-point key; new UI must use the same dictionaries. |
| MV3/CSP build | Generated source, fixed handlers, local assets, credential checks | PRESENT AND BETTER IN DAILY MUSIC | `chrome-extension/` remains generated; no remote executable code. |
| Release artifact configuration | Source supports exact optional providers/Google, but checked-in output depends on build environment | PARTIAL | Build production package from approved public configuration and run archive scans. |

## Implementation-driving conclusions

1. Keep Daily Music Local Music, IndexedDB, deletion, captions, lyrics, Google
   Sync, i18n, MV3, provider registry, gateways and packaging as authoritative.
2. Finish the pinned MineRadio account workflow with Daily Music branding and a
   full explicit login state machine; do not restore private transports.
3. Repair provider-aware main search, then integrate provider playlists, album
   and artist data into the normal sidebar/detail/shelf surfaces.
4. Preserve one queue/player/audio graph and add restart-safe source
   re-resolution before any remote playback capability can be enabled.
5. NetEase content, Qishui user login/content, QQ and Kugou remain unavailable
   until official contracts prove them. UI parity never changes that fact.
6. Keep all nine visuals, full browser-compatible customization and User FX
   Archive behavior unchanged, and verify them with real playing audio.
7. Treat the clean-port's CSP/module-order/visual research as selective evidence,
   never as a replacement application.

